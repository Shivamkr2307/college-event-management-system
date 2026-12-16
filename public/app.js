const state = {
  token: localStorage.getItem('mohandas_token') || null,
  user: null,
  stats: { registered_events: 0, completed_events: 0, learning_hours: 0, certificates: 0 },
  currentView: 'dashboard',
  browseTimeframe: 'upcoming',
  activeAttendeesEventId: null,
};

const DEMO_ACCOUNTS = {
  student: { email: 'gandharvkrishna94@mohandas.edu', password: 'Password123!' },
  organizer: { email: 'sarah.johnson@mohandas.edu', password: 'Password123!' },
  cultural: { email: 'cultural@mohandas.edu', password: 'Password123!' },
  admin: { email: 'admin@mohandas.edu', password: 'Password123!' },
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.error;
    throw err;
  }
  return data;
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatTimeRange(startIso, endIso) {
  const opts = { hour: '2-digit', minute: '2-digit' };
  const start = new Date(startIso).toLocaleTimeString(undefined, opts);
  if (!endIso) return start;
  const end = new Date(endIso).toLocaleTimeString(undefined, opts);
  return `${start} - ${end}`;
}

function formatCountdown(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return 'Started / Ended';
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const mins = Math.floor((diff / (1000 * 60)) % 60);
  return `${days}d ${hours}h ${mins}m`;
}

function getInitials(text) {
  const words = String(text || 'EV').trim().split(/\s+/);
  return (words[0]?.[0] || 'E') + (words[1]?.[0] || words[0]?.[1] || 'V');
}

function setToken(token) {
  state.token = token;
  if (token) {
    localStorage.setItem('mohandas_token', token);
  } else {
    localStorage.removeItem('mohandas_token');
  }
}

async function loadCurrentUser() {
  if (!state.token) {
    state.user = null;
    state.stats = { registered_events: 0, completed_events: 0, learning_hours: 0, certificates: 0 };
    updateUserUI();
    return;
  }
  try {
    const data = await apiFetch('/api/auth/me');
    state.user = data.user;
    state.stats = data.stats;
  } catch (_err) {
    setToken(null);
    state.user = null;
  }
  updateUserUI();
}

function updateUserUI() {
  const user = state.user;
  const navOrg = document.getElementById('navOrganizer');
  const navAdmin = document.getElementById('navAdmin');
  const authBtn = document.getElementById('openAuthModalBtn');

  if (user) {
    document.getElementById('userAvatar').textContent = getInitials(user.name).toUpperCase();
    document.getElementById('userName').textContent = user.name;
    document.getElementById('userRole').textContent = user.role;
    authBtn.textContent = 'Sign Out';
    document.getElementById('pageSubtitle').textContent =
      `Welcome back, ${user.name}! Signed in as ${user.role}.`;

    navOrg.classList.toggle('hidden', !['organizer', 'admin'].includes(user.role));
    navAdmin.classList.toggle('hidden', user.role !== 'admin');
  } else {
    document.getElementById('userAvatar').textContent = 'GU';
    document.getElementById('userName').textContent = 'Guest Visitor';
    document.getElementById('userRole').textContent = 'Not signed in';
    authBtn.textContent = 'Sign In / Register';
    document.getElementById('pageSubtitle').textContent =
      'Browse campus events or sign in with a demo role to register or manage events.';
    navOrg.classList.add('hidden');
    navAdmin.classList.add('hidden');
  }

  document.getElementById('kpiRegistered').textContent = state.stats.registered_events;
  document.getElementById('kpiCompleted').textContent = state.stats.completed_events;
  document.getElementById('kpiHours').textContent = `${state.stats.learning_hours}h`;
  document.getElementById('kpiCerts').textContent = state.stats.certificates;
}

function renderEventCard(ev, { showManageActions = false } = {}) {
  const tagsHtml = (ev.tags || [])
    .map((t) => `<span class="badge badge-tag">${escapeHtml(t)}</span>`)
    .join('');

  let statusBadge = '<span class="badge badge-green">Open</span>';
  if (ev.registration_status === 'cancelled') {
    statusBadge = '<span class="badge badge-red">Cancelled</span>';
  } else if (ev.registration_status === 'completed') {
    statusBadge = '<span class="badge">Completed</span>';
  } else if (ev.registration_status === 'full') {
    statusBadge = '<span class="badge badge-amber">Full</span>';
  } else if (ev.registration_status === 'deadline_passed') {
    statusBadge = '<span class="badge badge-amber">Deadline Passed</span>';
  }

  let actionHtml = '';
  if (showManageActions) {
    actionHtml = `
      <div class="card-actions">
        <button class="btn btn-secondary" data-action="attendees" data-id="${ev.id}">Attendees (${ev.registered_count})</button>
        <button class="btn btn-secondary" data-action="edit" data-id="${ev.id}">Edit</button>
        ${
          ev.status !== 'cancelled'
            ? `<button class="btn btn-danger-soft" data-action="cancel-event" data-id="${ev.id}">Cancel Event</button>`
            : ''
        }
      </div>
    `;
  } else if (ev.is_registered) {
    actionHtml = `
      <div class="card-actions">
        <span class="btn btn-success-soft">✓ Registered</span>
        ${
          !ev.is_past && ev.status === 'upcoming' && ev.my_registration_id
            ? `<button class="btn btn-danger-soft" data-action="cancel-reg" data-reg-id="${ev.my_registration_id}">Cancel</button>`
            : ''
        }
      </div>
    `;
  } else if (ev.registration_status === 'open') {
    actionHtml = `<button class="btn btn-primary" data-action="register" data-id="${ev.id}">Register Now</button>`;
  } else {
    actionHtml = `<button class="btn btn-secondary" disabled>${escapeHtml(
      ev.registration_status.replace('_', ' ').toUpperCase()
    )}</button>`;
  }

  return `
    <article class="event-card">
      <div class="event-avatar">${escapeHtml(getInitials(ev.title).toUpperCase())}</div>
      <div>
        <h4 class="event-title">${escapeHtml(ev.title)}</h4>
        <p class="event-desc">${escapeHtml(ev.description)}</p>
        <div class="event-meta-row">
          <span>📅 ${escapeHtml(formatDate(ev.event_date))}</span>
          <span>🕒 ${escapeHtml(formatTimeRange(ev.event_date, ev.end_date))}</span>
          <span>📍 ${escapeHtml(ev.venue)}</span>
          <span>⏳ Deadline: ${escapeHtml(formatDate(ev.registration_deadline))}</span>
        </div>
        <div class="badge-row">
          <span class="badge badge-blue">${escapeHtml(ev.category)}</span>
          <span class="badge">${escapeHtml(ev.level)}</span>
          ${statusBadge}
          <span class="badge">★ ${escapeHtml(ev.rating)}</span>
          ${tagsHtml}
        </div>
      </div>
      <div class="event-side">
        <div class="seat-stats">👥 ${ev.registered_count}/${ev.max_capacity} (${ev.available_seats} left)</div>
        <div class="seat-stats">⏱ ${escapeHtml(formatCountdown(ev.event_date))}</div>
        <div class="organizer-by">by ${escapeHtml(ev.organizer_name || 'Organizer')}</div>
        ${actionHtml}
      </div>
    </article>
  `;
}

async function loadDashboard() {
  const data = await apiFetch('/api/events?timeframe=upcoming');
  document.getElementById('heroUpcomingCount').textContent =
    `${data.count} Upcoming Event${data.count === 1 ? '' : 's'}`;

  const container = document.getElementById('featuredEventsList');
  if (data.events.length === 0) {
    container.innerHTML = '<div class="empty-state">No upcoming events scheduled right now.</div>';
    return;
  }
  container.innerHTML = data.events.slice(0, 5).map((e) => renderEventCard(e)).join('');
}

async function loadBrowseEvents() {
  const search = document.getElementById('searchInput').value.trim();
  const category = document.getElementById('categoryFilter').value;
  const date = document.getElementById('dateFilter').value;

  const params = new URLSearchParams({ timeframe: state.browseTimeframe });
  if (search) params.set('search', search);
  if (category && category !== 'all') params.set('category', category);
  if (date) params.set('date', date);

  const data = await apiFetch(`/api/events?${params.toString()}`);
  const container = document.getElementById('browseEventsList');
  if (data.events.length === 0) {
    container.innerHTML = '<div class="empty-state">No events match your current filters.</div>';
    return;
  }
  container.innerHTML = data.events.map((e) => renderEventCard(e)).join('');
}

async function loadMyRegistrations() {
  const container = document.getElementById('myRegistrationsList');
  if (!state.user) {
    container.innerHTML =
      '<div class="empty-state">Sign in as a student to view your registrations.</div>';
    return;
  }
  const includeCancelled = document.getElementById('includeCancelledCheckbox').checked;
  const data = await apiFetch(`/api/registrations/my?includeCancelled=${includeCancelled}`);
  if (data.registrations.length === 0) {
    container.innerHTML =
      '<div class="empty-state">You have no event registrations yet. Browse events to join!</div>';
    return;
  }

  container.innerHTML = data.registrations
    .map((reg) => {
      const ev = reg.event;
      const badgeClass =
        reg.status === 'cancelled'
          ? 'badge-red'
          : reg.status === 'attended'
            ? 'badge-blue'
            : 'badge-green';
      return `
        <article class="event-card">
          <div class="event-avatar">${escapeHtml(getInitials(ev.title).toUpperCase())}</div>
          <div>
            <h4 class="event-title">${escapeHtml(ev.title)}</h4>
            <p class="event-desc">${escapeHtml(ev.description)}</p>
            <div class="event-meta-row">
              <span>📅 ${escapeHtml(formatDate(ev.event_date))}</span>
              <span>📍 ${escapeHtml(ev.venue)}</span>
              <span>Registered on ${escapeHtml(formatDate(reg.registered_at))}</span>
            </div>
            <div class="badge-row">
              <span class="badge ${badgeClass}">${escapeHtml(reg.status.toUpperCase())}</span>
              <span class="badge">${escapeHtml(ev.category)}</span>
            </div>
          </div>
          <div class="event-side">
            <div class="seat-stats">👥 ${ev.registered_count}/${ev.max_capacity}</div>
            <div class="organizer-by">by ${escapeHtml(ev.organizer_name)}</div>
            ${
              reg.can_cancel
                ? `<button class="btn btn-danger-soft" data-action="cancel-reg" data-reg-id="${reg.id}">Cancel Registration</button>`
                : ''
            }
          </div>
        </article>
      `;
    })
    .join('');
}

async function loadOrganizerConsole() {
  if (!state.user || !['organizer', 'admin'].includes(state.user.role)) return;
  const data = await apiFetch('/api/organizer/summary');
  document.getElementById('orgTotalEvents').textContent = data.summary.total_events;
  document.getElementById('orgUpcomingEvents').textContent = data.summary.upcoming_events;
  document.getElementById('orgTotalRegs').textContent = data.summary.total_registrations;
  document.getElementById('orgAvailableSeats').textContent = data.summary.total_available_seats;

  const container = document.getElementById('organizerEventsList');
  if (data.events.length === 0) {
    container.innerHTML = '<div class="empty-state">No events created yet.</div>';
    return;
  }
  container.innerHTML = data.events
    .map((e) => renderEventCard(e, { showManageActions: true }))
    .join('');
}

async function loadAdminUsers() {
  if (!state.user || state.user.role !== 'admin') return;
  const data = await apiFetch('/api/admin/users');
  const wrap = document.getElementById('adminUsersTable');
  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>ID</th><th>Name</th><th>Email</th><th>Department</th><th>Role</th>
        </tr>
      </thead>
      <tbody>
        ${data.users
          .map(
            (u) => `
          <tr>
            <td>${u.id}</td>
            <td>${escapeHtml(u.name)}</td>
            <td>${escapeHtml(u.email)}</td>
            <td>${escapeHtml(u.department || '-')}</td>
            <td>
              <select class="input role-select" data-user-id="${u.id}">
                <option value="student" ${u.role === 'student' ? 'selected' : ''}>student</option>
                <option value="organizer" ${u.role === 'organizer' ? 'selected' : ''}>organizer</option>
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
              </select>
            </td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

async function loadApiDocs() {
  const data = await apiFetch('/api/docs');
  const wrap = document.getElementById('apiDocsTable');
  wrap.innerHTML = `
    <table>
      <thead>
        <tr><th>Method</th><th>Endpoint</th><th>Access</th><th>Purpose</th></tr>
      </thead>
      <tbody>
        ${data.endpoints
          .map(
            (ep) => `
          <tr>
            <td><span class="badge badge-blue">${escapeHtml(ep.method)}</span></td>
            <td><code>${escapeHtml(ep.path)}</code></td>
            <td>${escapeHtml(ep.access)}</td>
            <td>${escapeHtml(ep.purpose)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

async function openAttendeesModal(eventId, search = '') {
  state.activeAttendeesEventId = eventId;
  const modal = document.getElementById('attendeesModal');
  modal.classList.remove('hidden');

  const query = search ? `?search=${encodeURIComponent(search)}` : '';
  const data = await apiFetch(`/api/events/${eventId}/registrations${query}`);

  document.getElementById('attendeesModalTitle').textContent = `Attendees: ${data.event_title}`;
  document.getElementById('attendeesModalMeta').textContent =
    `${data.total_registrations}/${data.max_capacity} registered · ${data.available_seats} seats left · Status: ${data.registration_status}`;

  const wrap = document.getElementById('attendeesListWrap');
  if (data.attendees.length === 0) {
    wrap.innerHTML = '<div class="empty-state">No registered students match your search.</div>';
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr><th>Student</th><th>Email</th><th>Department</th><th>Status</th><th>Registered</th></tr>
      </thead>
      <tbody>
        ${data.attendees
          .map(
            (a) => `
          <tr>
            <td>${escapeHtml(a.student_name)}</td>
            <td>${escapeHtml(a.student_email)}</td>
            <td>${escapeHtml(a.department || '-')}</td>
            <td><span class="badge badge-green">${escapeHtml(a.registration_status)}</span></td>
            <td>${escapeHtml(formatDate(a.registered_at))}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

function switchView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });

  const titles = {
    dashboard: 'Student Dashboard',
    browse: 'Browse Campus Events',
    registrations: 'My Registrations',
    organizer: 'Organizer Console',
    admin: 'Admin User Management',
    api: 'API Explorer',
  };
  document.getElementById('pageTitle').textContent = titles[viewName] || 'Dashboard';
  refreshActiveView();
}

async function refreshActiveView() {
  try {
    if (state.currentView === 'dashboard') await loadDashboard();
    else if (state.currentView === 'browse') await loadBrowseEvents();
    else if (state.currentView === 'registrations') await loadMyRegistrations();
    else if (state.currentView === 'organizer') await loadOrganizerConsole();
    else if (state.currentView === 'admin') await loadAdminUsers();
    else if (state.currentView === 'api') await loadApiDocs();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function demoSignIn(key) {
  const creds = DEMO_ACCOUNTS[key];
  if (!creds) return;
  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(creds),
    });
    setToken(data.token);
    await loadCurrentUser();
    document.getElementById('authModal').classList.add('hidden');
    showToast(`Signed in as ${data.user.name} (${data.user.role})`, 'success');
    if (data.user.role === 'organizer') switchView('organizer');
    else if (data.user.role === 'admin') switchView('admin');
    else switchView('dashboard');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function toDatetimeLocalValue(iso) {
  const d = new Date(iso);
  const offsetMs = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
}

function resetEventForm() {
  document.getElementById('editEventId').value = '';
  document.getElementById('eventForm').reset();
  document.getElementById('eventFormHeading').textContent = 'Create New Event';
  document.getElementById('eventSubmitBtn').textContent = 'Create Event';
  document.getElementById('cancelEditBtn').classList.add('hidden');
}

function bindEvents() {
  // Navigation
  document.getElementById('sidebarNav').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-item');
    if (btn) switchView(btn.dataset.view);
  });

  document.getElementById('viewAllEventsBtn').addEventListener('click', () => {
    switchView('browse');
  });

  // Auth modal & sign out
  const openAuth = () => document.getElementById('authModal').classList.remove('hidden');
  document.getElementById('authActionBtn').addEventListener('click', openAuth);
  document.getElementById('openAuthModalBtn').addEventListener('click', async () => {
    if (state.user) {
      setToken(null);
      await loadCurrentUser();
      showToast('Signed out', 'info');
      switchView('dashboard');
    } else {
      openAuth();
    }
  });
  document.getElementById('closeAuthModal').addEventListener('click', () => {
    document.getElementById('authModal').classList.add('hidden');
  });

  // Auth modal tabs
  document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-auth-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const isLogin = btn.dataset.authTab === 'login';
      document.getElementById('loginForm').classList.toggle('hidden', !isLogin);
      document.getElementById('registerForm').classList.toggle('hidden', isLogin);
    });
  });

  // Quick demo buttons
  document.addEventListener('click', (e) => {
    const demoBtn = e.target.closest('[data-demo]');
    if (demoBtn) demoSignIn(demoBtn.dataset.demo);
  });

  // Login submit
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('loginEmail').value,
          password: document.getElementById('loginPassword').value,
        }),
      });
      setToken(data.token);
      await loadCurrentUser();
      document.getElementById('authModal').classList.add('hidden');
      showToast(`Welcome back, ${data.user.name}!`, 'success');
      refreshActiveView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Register submit
  document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('regName').value,
          email: document.getElementById('regEmail').value,
          department: document.getElementById('regDepartment').value,
          password: document.getElementById('regPassword').value,
        }),
      });
      setToken(data.token);
      await loadCurrentUser();
      document.getElementById('authModal').classList.add('hidden');
      showToast('Student account created & signed in!', 'success');
      refreshActiveView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Browse filters
  document.getElementById('searchInput').addEventListener('input', loadBrowseEvents);
  document.getElementById('categoryFilter').addEventListener('change', loadBrowseEvents);
  document.getElementById('dateFilter').addEventListener('change', loadBrowseEvents);
  document.getElementById('timeframeTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-timeframe]');
    if (!btn) return;
    document.querySelectorAll('#timeframeTabs .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.browseTimeframe = btn.dataset.timeframe;
    loadBrowseEvents();
  });
  document.getElementById('clearFiltersBtn').addEventListener('click', () => {
    document.getElementById('searchInput').value = '';
    document.getElementById('categoryFilter').value = 'all';
    document.getElementById('dateFilter').value = '';
    loadBrowseEvents();
  });

  document.getElementById('includeCancelledCheckbox').addEventListener('change', loadMyRegistrations);

  // Event card actions delegation
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    try {
      if (action === 'register') {
        if (!state.user) {
          openAuth();
          showToast('Please sign in as a student to register for events.', 'info');
          return;
        }
        await apiFetch(`/api/events/${btn.dataset.id}/register`, { method: 'POST' });
        showToast('Successfully registered for the event!', 'success');
        await loadCurrentUser();
        await refreshActiveView();
      } else if (action === 'cancel-reg') {
        await apiFetch(`/api/registrations/${btn.dataset.regId}`, { method: 'DELETE' });
        showToast('Registration cancelled.', 'success');
        await loadCurrentUser();
        await refreshActiveView();
      } else if (action === 'attendees') {
        document.getElementById('attendeeSearchInput').value = '';
        await openAttendeesModal(btn.dataset.id);
      } else if (action === 'cancel-event') {
        await apiFetch(`/api/events/${btn.dataset.id}/cancel`, { method: 'PATCH' });
        showToast('Event cancelled.', 'success');
        await refreshActiveView();
      } else if (action === 'edit') {
        const data = await apiFetch(`/api/events/${btn.dataset.id}`);
        const ev = data.event;
        document.getElementById('editEventId').value = ev.id;
        document.getElementById('evTitle').value = ev.title;
        document.getElementById('evCategory').value = ev.category;
        document.getElementById('evVenue').value = ev.venue;
        document.getElementById('evCapacity').value = ev.max_capacity;
        document.getElementById('evDate').value = toDatetimeLocalValue(ev.event_date);
        document.getElementById('evDeadline').value = toDatetimeLocalValue(ev.registration_deadline);
        document.getElementById('evLevel').value = ev.level;
        document.getElementById('evTags').value = (ev.tags || []).join(', ');
        document.getElementById('evDesc').value = ev.description;
        document.getElementById('eventFormHeading').textContent = `Edit Event #${ev.id}`;
        document.getElementById('eventSubmitBtn').textContent = 'Save Changes';
        document.getElementById('cancelEditBtn').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Organizer create/edit form
  document.getElementById('cancelEditBtn').addEventListener('click', resetEventForm);
  document.getElementById('eventForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('editEventId').value;
    const payload = {
      title: document.getElementById('evTitle').value,
      category: document.getElementById('evCategory').value,
      venue: document.getElementById('evVenue').value,
      max_capacity: Number(document.getElementById('evCapacity').value),
      event_date: new Date(document.getElementById('evDate').value).toISOString(),
      registration_deadline: new Date(document.getElementById('evDeadline').value).toISOString(),
      level: document.getElementById('evLevel').value,
      tags: document.getElementById('evTags').value,
      description: document.getElementById('evDesc').value,
    };

    try {
      if (editId) {
        await apiFetch(`/api/events/${editId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('Event updated successfully!', 'success');
      } else {
        await apiFetch('/api/events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Event created successfully!', 'success');
      }
      resetEventForm();
      await loadOrganizerConsole();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Attendees modal close & search
  document.getElementById('closeAttendeesModal').addEventListener('click', () => {
    document.getElementById('attendeesModal').classList.add('hidden');
  });
  document.getElementById('attendeeSearchInput').addEventListener('input', (e) => {
    if (state.activeAttendeesEventId) {
      openAttendeesModal(state.activeAttendeesEventId, e.target.value);
    }
  });

  // Admin create user & change role
  document.getElementById('adminUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('admName').value,
          email: document.getElementById('admEmail').value,
          password: document.getElementById('admPassword').value,
          role: document.getElementById('admRole').value,
        }),
      });
      e.target.reset();
      showToast('User account created!', 'success');
      await loadAdminUsers();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.addEventListener('change', async (e) => {
    if (!e.target.classList.contains('role-select')) return;
    const userId = e.target.dataset.userId;
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: e.target.value }),
      });
      showToast('User role updated!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
      await loadAdminUsers();
    }
  });

  // Health check button in API Explorer
  document.getElementById('testHealthBtn').addEventListener('click', async () => {
    const preview = document.getElementById('apiResponsePreview');
    const data = await apiFetch('/api/health');
    preview.textContent = JSON.stringify(data, null, 2);
    preview.classList.remove('hidden');
  });
}

(async function init() {
  bindEvents();
  await loadCurrentUser();
  await loadDashboard();
})();
