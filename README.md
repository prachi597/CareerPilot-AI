# CareerPilot AI

**CareerPilot AI** is an AI-powered career development platform designed to help users understand their resumes, evaluate their skills, and prepare for career opportunities.

The platform provides secure user authentication, resume management, AI-powered resume analysis, and profile management through a modern web interface.

## Key Features

### 1. User Authentication
- User registration and login.
- JWT-based authentication.
- Secure password hashing using bcrypt.
- HTTP-only refresh token cookies.
- Session persistence and logout functionality.

### 2. Resume Management
- Upload PDF resumes (maximum 5 MB).
- Extract text from uploaded PDF documents.
- View and manage saved resumes.
- Download and delete uploaded resumes.
- Private resume access for authenticated users.

### 3. AI-Powered Resume Analysis
- Analyze uploaded resumes using AI.
- Evaluate resumes against selected target career roles.
- Generate resume scores and structured feedback.
- Identify skills, experience, education, and projects.
- Save and access previous analysis results.
- Maintain separate analysis records for different target roles.

### 4. Profile Management
- View and update personal profile information.
- Save profile changes.
- Access profile information through authenticated APIs.

### 5. Dashboard
- Centralized dashboard for accessing platform features.
- Resume and analysis management.
- Navigation between profile, resumes, and analysis pages.

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS |
| Backend | Node.js, Express.js |
| AI Service | Python, FastAPI |
| Database | PostgreSQL |
| ORM | Prisma |
| AI Integration | Groq API, LLM |
| PDF Processing | pypdf |
| Authentication | JWT, bcryptjs |
| Testing | Node.js Test Runner, pytest, Supertest |
| Version Control | Git, GitHub |

## System Architecture

```text
                  React Frontend
                       |
                       |
                 Express Backend
                  /          \
                 /            \
          PostgreSQL       FastAPI AI Service
                               |
                         PDF Text Extraction
                               |
                         Resume Analysis
                               |
                         LLM Integration
                               |
                         Analysis Result
                               |
                         Express Backend
                               |
                           PostgreSQL
```

The React frontend communicates with the Express backend. Express handles authentication, database operations, and communication with the internal FastAPI AI service.

The AI service processes resume content and generates structured analysis results using an LLM.

## Project Structure

```text
CareerPilot-AI/
|
|-- frontend/
|   |-- src/
|       |-- api/
|       |-- components/
|       |-- context/
|       |-- pages/
|       |-- App.jsx
|       |-- main.jsx
|
|-- backend/
|   |-- prisma/
|   |-- src/
|       |-- config/
|       |-- middleware/
|       |-- modules/
|       |   |-- auth/
|       |   |-- documents/
|       |   |-- health/
|       |   |-- profile/
|       |   |-- resume-analysis/
|       |-- app.js
|       |-- server.js
|   |-- test/
|
|-- ai-service/
|   |-- app/
|       |-- routers/
|       |-- services/
|       |-- rag/
|       |-- main.py
|   |-- tests/
|   |-- requirements.txt
|
|-- docker-compose.yml
|-- README.md
```

## API Overview

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Register a new user |
| POST | `/auth/login` | Login |
| POST | `/auth/refresh` | Refresh authentication session |
| POST | `/auth/logout` | Logout |
| GET | `/auth/me` | Get authenticated user |

### Profile

| Method | Endpoint | Description |
|---|---|---|
| GET | `/profile` | Retrieve user profile |
| PUT | `/profile` | Update user profile |

### Resume Management

| Method | Endpoint | Description |
|---|---|---|
| POST | `/documents/resume` | Upload resume |
| GET | `/documents/resume` | List resumes |
| GET | `/documents/resume/:id` | Get resume details |
| GET | `/documents/resume/:id/download` | Download resume |
| POST | `/documents/resume/:id/extract-text` | Extract resume text |
| DELETE | `/documents/resume/:id` | Delete resume |

### Resume Analysis

| Method | Endpoint | Description |
|---|---|---|
| POST | `/resumes/:documentId/analyze` | Analyze a resume |
| GET | `/resumes/analyses` | List analysis history |
| GET | `/resumes/analyses/:id` | Get analysis details |

### AI Service

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | AI service health check |
| POST | `/documents/extract-text` | Extract PDF text |
| POST | `/resumes/analyze` | Perform AI resume analysis |

**Note:** AI service endpoints are internal service endpoints and require service authentication.

## Installation and Setup

### Prerequisites

- Node.js 22 or newer
- Python 3.11 or newer
- PostgreSQL
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/prachi597/CareerPilot-AI.git
cd CareerPilot-AI
```

### 2. Start PostgreSQL

If using Docker Compose:

```bash
docker compose up -d
```

### 3. Configure and Start Backend

```bash
cd backend
copy .env.example .env
npm install
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Configure the required environment variables in `backend/.env` before starting the backend.

Backend runs at:

`http://localhost:4000`

### 4. Configure and Start AI Service

Open another terminal:

```bash
cd ai-service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Configure the required AI service environment variables before starting it.

AI service runs at:

`http://localhost:8000`

Interactive API documentation:

`http://localhost:8000/docs`

### 5. Start Frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at:

`http://localhost:5173`

## Testing

### Backend Tests

```bash
cd backend
npm test
```

### AI Service Tests

```bash
cd ai-service
.venv\Scripts\activate
python -m pytest
```

### Frontend Production Build

```bash
cd frontend
npm run build
```

## Security Highlights

- Password hashing using bcrypt.
- JWT-based authentication.
- HTTP-only refresh token cookies.
- Protected backend routes.
- Request validation.
- Rate limiting for sensitive authentication operations.
- Secure HTTP headers using Helmet.
- CORS configuration.
- PDF upload size and file-type validation.
- Internal AI service authentication.
- User-specific access controls for private resume resources.

## Future Enhancements

The following features are planned for future development:

- Job description matching.
- Personalized career guidance.
- Skill gap analysis and learning recommendations.
- AI-powered interview preparation.
- Retrieval-Augmented Generation (RAG) for document-based career assistance.
- Additional career planning tools.

These are planned enhancements and are not part of the currently implemented feature set.

## Author

**Prachi Patil**

GitHub: [prachi597](https://github.com/prachi597)

---

*CareerPilot AI – Building a smarter path towards career growth.*