const bcrypt = require('bcryptjs');
const config = require('../config');
const db = require('./database');

function addDays(baseDate, days, hour = 10, minute = 0) {
  const d = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

function seedIfEmpty() {
  const existing = db.get('SELECT COUNT(*) AS count FROM users');
  if (existing && existing.count > 0) {
    return false;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const passwordHash = bcrypt.hashSync('Password123!', config.bcryptRounds);

  db.transaction(() => {
    const users = [
      {
        name: 'Campus Admin',
        email: 'admin@mohandas.edu',
        role: 'admin',
        department: 'Administration',
      },
      {
        name: 'Dr. Sarah Johnson',
        email: 'sarah.johnson@mohandas.edu',
        role: 'organizer',
        department: 'Computer Science',
      },
      {
        name: 'Cultural Committee',
        email: 'cultural@mohandas.edu',
        role: 'organizer',
        department: 'Student Affairs',
      },
      {
        name: 'Gandharv Krishna',
        email: 'gandharvkrishna94@mohandas.edu',
        role: 'student',
        department: 'Computer Science',
      },
      {
        name: 'Aarav Sharma',
        email: 'aarav.sharma@mohandas.edu',
        role: 'student',
        department: 'Electronics',
      },
      {
        name: 'Priya Nair',
        email: 'priya.nair@mohandas.edu',
        role: 'student',
        department: 'Information Technology',
      },
    ];

    const userIds = {};
    for (const u of users) {
      const res = db.run(
        `INSERT INTO users (name, email, password_hash, role, department, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [u.name, u.email, passwordHash, u.role, u.department, nowIso],
        { persist: false }
      );
      userIds[u.email] = res.lastInsertRowid;
    }

    const events = [
      {
        title: 'Blockchain Technology Workshop',
        description:
          'Learn the fundamentals of blockchain technology, smart contracts, and build your first decentralized DApp with hands-on guidance.',
        category: 'Technology',
        level: 'Intermediate',
        tags: ['Blockchain', 'Cryptocurrency', 'Web3'],
        venue: 'Tech Lab A',
        event_date: addDays(now, 6, 10, 0),
        end_date: addDays(now, 6, 16, 0),
        registration_deadline: addDays(now, 5, 23, 59),
        max_capacity: 50,
        rating: 4.8,
        learning_hours: 6,
        status: 'upcoming',
        organizer_id: userIds['sarah.johnson@mohandas.edu'],
      },
      {
        title: 'Cultural Night 2026',
        description:
          'Join us for an unforgettable evening of cultural performances, music ensembles, classical dance, and student art celebrations.',
        category: 'Cultural',
        level: 'All Levels',
        tags: ['Dance', 'Music', 'Art'],
        venue: 'Main Auditorium',
        event_date: addDays(now, 11, 18, 0),
        end_date: addDays(now, 11, 22, 0),
        registration_deadline: addDays(now, 10, 18, 0),
        max_capacity: 200,
        rating: 4.9,
        learning_hours: 4,
        status: 'upcoming',
        organizer_id: userIds['cultural@mohandas.edu'],
      },
      {
        title: 'AI & Machine Learning Bootcamp',
        description:
          'Deep dive into neural networks, transformers, and practical ML deployment pipelines using Python and PyTorch.',
        category: 'Technology',
        level: 'Beginner',
        tags: ['AI', 'Machine Learning', 'Python'],
        venue: 'Innovation Center Hall 2',
        event_date: addDays(now, 15, 9, 30),
        end_date: addDays(now, 15, 17, 0),
        registration_deadline: addDays(now, 13, 23, 59),
        max_capacity: 60,
        rating: 4.9,
        learning_hours: 8,
        status: 'upcoming',
        organizer_id: userIds['sarah.johnson@mohandas.edu'],
      },
      {
        title: 'Cloud Native & Kubernetes Summit',
        description:
          'Hands-on session covering container orchestration, CI/CD pipelines, and resilient microservices architecture.',
        category: 'Workshop',
        level: 'Advanced',
        tags: ['Docker', 'Kubernetes', 'DevOps'],
        venue: 'Seminar Hall B',
        event_date: addDays(now, 20, 11, 0),
        end_date: addDays(now, 20, 16, 0),
        registration_deadline: addDays(now, 18, 23, 59),
        max_capacity: 40,
        rating: 4.7,
        learning_hours: 5,
        status: 'upcoming',
        organizer_id: userIds['sarah.johnson@mohandas.edu'],
      },
      {
        title: 'Annual Entrepreneurship Ideathon',
        description:
          'Pitch startup ideas to industry mentors and campus investors with live feedback and seed-grant opportunities.',
        category: 'Business',
        level: 'All Levels',
        tags: ['Startup', 'Pitch', 'Leadership'],
        venue: 'E-Cell Auditorium',
        event_date: addDays(now, -10, 10, 0),
        end_date: addDays(now, -10, 17, 0),
        registration_deadline: addDays(now, -12, 23, 59),
        max_capacity: 120,
        rating: 4.8,
        learning_hours: 7,
        status: 'completed',
        organizer_id: userIds['cultural@mohandas.edu'],
      },
      {
        title: 'Full-Stack Web Security Clinic',
        description:
          'Interactive audit of OWASP Top 10 vulnerabilities, JWT hardening, and secure API design patterns.',
        category: 'Technology',
        level: 'Intermediate',
        tags: ['Security', 'OWASP', 'JWT'],
        venue: 'Cyber Lab 104',
        event_date: addDays(now, -22, 14, 0),
        end_date: addDays(now, -22, 18, 0),
        registration_deadline: addDays(now, -24, 23, 59),
        max_capacity: 45,
        rating: 4.9,
        learning_hours: 4,
        status: 'completed',
        organizer_id: userIds['sarah.johnson@mohandas.edu'],
      },
    ];

    const eventIds = [];
    for (const ev of events) {
      const res = db.run(
        `INSERT INTO events (
          title, description, category, level, tags, venue,
          event_date, end_date, registration_deadline, max_capacity,
          rating, learning_hours, status, organizer_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ev.title,
          ev.description,
          ev.category,
          ev.level,
          JSON.stringify(ev.tags),
          ev.venue,
          ev.event_date,
          ev.end_date,
          ev.registration_deadline,
          ev.max_capacity,
          ev.rating,
          ev.learning_hours,
          ev.status,
          ev.organizer_id,
          nowIso,
          nowIso,
        ],
        { persist: false }
      );
      eventIds.push(res.lastInsertRowid);
    }

    // Seed sample registrations
    const sampleRegistrations = [
      // Gandharv registered for Cultural Night & Blockchain Workshop & past events
      {
        event_id: eventIds[1],
        student_id: userIds['gandharvkrishna94@mohandas.edu'],
        status: 'registered',
      },
      {
        event_id: eventIds[2],
        student_id: userIds['gandharvkrishna94@mohandas.edu'],
        status: 'registered',
      },
      {
        event_id: eventIds[4],
        student_id: userIds['gandharvkrishna94@mohandas.edu'],
        status: 'attended',
      },
      {
        event_id: eventIds[5],
        student_id: userIds['gandharvkrishna94@mohandas.edu'],
        status: 'attended',
      },
      // Aarav & Priya registrations
      {
        event_id: eventIds[0],
        student_id: userIds['aarav.sharma@mohandas.edu'],
        status: 'registered',
      },
      {
        event_id: eventIds[0],
        student_id: userIds['priya.nair@mohandas.edu'],
        status: 'registered',
      },
      {
        event_id: eventIds[1],
        student_id: userIds['aarav.sharma@mohandas.edu'],
        status: 'registered',
      },
    ];

    for (const reg of sampleRegistrations) {
      db.run(
        `INSERT INTO registrations (event_id, student_id, status, registered_at)
         VALUES (?, ?, ?, ?)`,
        [reg.event_id, reg.student_id, reg.status, nowIso],
        { persist: false }
      );
    }
  });

  return true;
}

if (require.main === module) {
  (async () => {
    await db.initDatabase();
    const seeded = seedIfEmpty();
    console.log(seeded ? 'Database seeded successfully.' : 'Database already contains data.');
    db.closeDatabase();
  })();
}

module.exports = {
  seedIfEmpty,
};
