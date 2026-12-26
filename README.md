# CareerPilot AI

Stage 0 is the foundation: a React shell, an Express API, a FastAPI service, and an empty PostgreSQL database. No accounts or AI features yet.

The browser will talk only to Express. Express is the only service that writes to PostgreSQL. FastAPI will do the model work in later stages.

## What you need installed

- Node.js 22 or newer (this project was set up with Node 24)
- Python 3.11 or newer (this project was set up with Python 3.14)
- Docker Desktop, so PostgreSQL can run with one command

Docker was not installed on the machine used for the first setup. The Compose file is ready. Install Docker Desktop, then start the database with the command below. Until Docker is available, PostgreSQL has to be running on port 5432 with the user, password, and database name in `backend/.env.example`.

## 1. Start PostgreSQL

From the project root:

```powershell
docker compose up -d
```

`docker compose up -d` reads `docker-compose.yml`, downloads the Postgres 16 image the first time, and starts it in the background. `-d` means detached, so the terminal is free again. The database listens on `localhost:5432`. The local user, password, and database name are all `careerpilot`. That password is only for your machine. Change it before anyone else can reach the database.

Check that the container is healthy:

```powershell
docker compose ps
```

Stop it later with:

```powershell
docker compose down
```

`docker compose down` stops the container and keeps the data volume. Your tables remain the next time you start it.

## 2. Configure and run the Express API

```powershell
cd backend
Copy-Item .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm test
npm run dev
```

- `Copy-Item .env.example .env` creates your local secret file. Git ignores `.env`.
- `npm install` downloads the libraries listed in `package.json` into `node_modules`.
- `npx prisma generate` builds the Prisma client from `prisma/schema.prisma`.
- `npx prisma migrate dev --name init` creates the tables in PostgreSQL and saves the SQL under `prisma/migrations`. Run this once on a new database. Later schema changes get a new migration name.
- `npm test` calls `GET /health` and expects the database to answer.
- `npm run dev` starts the API at http://localhost:4000 and restarts it when you edit a file.

Health check:

```powershell
Invoke-RestMethod http://localhost:4000/health
```

A live database returns `status: ok` and `database: up`.

## 3. Run the FastAPI service

Open a second terminal:

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m pytest
.\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

- `python -m venv .venv` creates an isolated Python folder so these libraries are not installed for the whole computer.
- `pip install -r requirements.txt` installs FastAPI, Uvicorn, and pytest into that folder.
- `pytest` calls the FastAPI health route without starting a public server.
- `uvicorn ... --reload --port 8000` serves the AI service at http://localhost:8000 and reloads when Python files change.

Health check:

```powershell
Invoke-RestMethod http://localhost:8000/health
```

Stage 0 does not call a language model, so this check only tells you the Python process is up. FastAPI also serves interactive docs at http://localhost:8000/docs.

## 4. Run the React app

Open a third terminal:

```powershell
cd frontend
npm install
npm run dev
```

Vite serves the shell at http://localhost:5173. `npm run build` writes a production bundle into `frontend/dist` when you want to confirm the UI compiles.

## Layout

```text
frontend/                 React + Vite + Tailwind
backend/                  Express + Prisma
backend/prisma/           PostgreSQL schema and migrations
backend/src/modules/      one folder per future feature
ai-service/               FastAPI
ai-service/app/routers/   HTTP routes
ai-service/app/services/  model logic, added later
ai-service/app/rag/       retrieval, added later
docker-compose.yml        local PostgreSQL
```

Environment variable names live in each service's `.env.example`. Real keys stay in `.env`, which is gitignored.
