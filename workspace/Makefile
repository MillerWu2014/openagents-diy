.PHONY: dev preview test test-backend test-backend-full migrate build lint

dev:
	cd frontend && npm run desktop

preview:
	cd frontend && npm run dev

test:
	cd frontend && npm run typecheck:desktop && npm test
	cd ../packages/agent-connector && npm test

test-backend:
	cd backend && DATABASE_URL=sqlite:// BACKGROUND_JOBS_ENABLED=false python3 -m pytest @tests/desktop_suite.txt

test-backend-full:
	cd backend && DATABASE_URL=sqlite:// BACKGROUND_JOBS_ENABLED=false python3 -m pytest tests/

migrate:
	cd backend && alembic upgrade head

build:
	cd frontend && npm run desktop:build -- --debug --no-sign

lint:
	cd backend && python3 -m ruff check app/
