# College Event & Registration Management System (Mohandas Event System)

Full-stack backend platform and web dashboard for college event creation, role-based access control, student registrations, capacity/deadline enforcement, and organizer attendee analytics.

## Features

- **Authentication & Roles (`student`, `organizer`, `admin`)**
  - Secure password hashing with `bcrypt` (`bcryptjs`)
  - Stateless JWT authentication (`Authorization: Bearer <token>`)
  - Role-based guards and ownership checks across all management routes
- **Event Management**
  - Create events with title, description, category, venue, date, registration deadline, and maximum capacity
  - Update or cancel events (restricted to the owning organizer or admin)
  - Filter upcoming vs. past events and search by title, category, or date
  - Date & capacity validation (prevents past event dates, deadlines after event dates, or shrinking capacity below active registrations)
- **Event Registration**
  - Students can register for upcoming events with atomic capacity checks
  - Prevents duplicate registrations, post-deadline registrations, full-event registrations, and cancelled/past event registrations
  - Students can view and cancel their own registrations when permitted
- **Organizer Dashboard APIs & UI**
  - View total registrations, available seats, and live registration status (`open`, `full`, `deadline_passed`, `cancelled`, `completed`)
  - Retrieve registered student lists and search attendees by name or email
  - Interactive Student Dashboard, Browse Events, My Registrations, Organizer Console, Admin Users, and API Explorer web UI

## Quick Start

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.

### Seeded Demo Accounts

All seeded accounts use password: `Password123!`

| Role | Email |
| :--- | :--- |
| Student | `gandharvkrishna94@mohandas.edu` |
| Organizer | `sarah.johnson@mohandas.edu` |
| Organizer 2 | `cultural@mohandas.edu` |
| Admin | `admin@mohandas.edu` |

## API Endpoints

| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register student account |
| `POST` | `/api/auth/login` | Public | Authenticate & obtain JWT |
| `GET` | `/api/auth/me` | Authenticated | Current user profile & stats |
| `POST` | `/api/events` | Organizer / Admin | Create an event |
| `GET` | `/api/events` | Public / Auth | List & search events (`timeframe`, `search`, `category`, `date`) |
| `GET` | `/api/events/:id` | Public / Auth | Event details & available seats |
| `PUT` | `/api/events/:id` | Owner / Admin | Update an event |
| `PATCH` | `/api/events/:id/cancel` | Owner / Admin | Cancel an event |
| `POST` | `/api/events/:id/register` | Student | Register for an upcoming event |
| `GET` | `/api/events/:id/registrations` | Owner / Admin | View & search event attendees (`?search=`) |
| `GET` | `/api/registrations/my` | Authenticated | View own registrations |
| `DELETE` | `/api/registrations/:id` | Owner / Admin | Cancel own registration |
| `GET` | `/api/organizer/summary` | Organizer / Admin | Organizer dashboard metrics |
| `GET` | `/api/organizer/events` | Organizer / Admin | List organizer's managed events |
| `GET` | `/api/admin/users` | Admin | List all users |
| `POST` | `/api/admin/users` | Admin | Create organizer/admin/student account |
| `PATCH` | `/api/admin/users/:id/role` | Admin | Update user role |

## Running Tests

```bash
npm test
```
