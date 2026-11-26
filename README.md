# Company Bureau CRM

Production-grade **Modular Monolith CRM** built with **Node.js
(CommonJS)**, **Express**, **PostgreSQL**, **Redis**, and **JWT**.

All external integrations (Outlook, AML, Xero, CRO, DocuSign,
Search4Less, Telephony, Diligent) are exposed under a unified `/api`
surface.

------------------------------------------------------------------------

## 🚀 Project Overview

### Tech Stack

-   **Backend:** Node.js, Express (CommonJS)
-   **Database:** PostgreSQL
-   **Cache / Queue:** Redis
-   **Authentication:** JWT (Access + Refresh Tokens)
-   **Security:** bcrypt, Helmet, CORS, Rate Limiting
-   **Testing:** Jest
-   **Linting & Formatting:** ESLint, Prettier
-   **Containerization:** Docker & Docker Compose

------------------------------------------------------------------------

## 🏗 Architecture

**Pattern:** Modular Monolith\
Single deployable application with clearly separated modules and
integrations.

    src/
    ├── app.js
    ├── server.js
    ├── config/
    ├── modules/
    ├── integrations/
    ├── database/
    ├── infrastructure/
    ├── middleware/
    ├── shared/
    └── routes.js

### Design Principles

-   Each module owns its controller, service, routes, validation, and
    repository.
-   Integrations are isolated from business logic.
-   Shared folder contains only constants, enums, DTOs, and utilities.
-   Centralized error handling.
-   JWT-based stateless authentication.
-   Role-based access control (RBAC).

------------------------------------------------------------------------

## 🔐 Authentication

### Token Strategy

-   **Access Token:** 15 minutes
-   **Refresh Token:** 7 days
-   Refresh tokens stored **hashed** in DB
-   Token rotation enabled
-   Optional JWT secret rotation supported

------------------------------------------------------------------------

## 👥 Role-Based Access Control (RBAC)

Supported roles:

-   `admin`
-   `agent`
-   `customer`


------------------------------------------------------------------------

## ⚙️ Setup

### Development (Local)

``` bash
cp .env
npm install
npm run dev
```

App runs on:

http://localhost:3000

Health check:

GET /api/health

------------------------------------------------------------------------

### Production

``` bash
npm ci --only=production
npm start
```

Recommended:

-   Use PM2
-   Use Nginx reverse proxy
-   Use HTTPS

------------------------------------------------------------------------

## 🔒 Security

-   bcrypt password hashing
-   Hashed refresh tokens
-   JWT secret rotation
-   Helmet security headers
-   Strict CORS configuration
-   Rate limiting enabled
-   Centralized error responses

------------------------------------------------------------------------

## 📌 Status

-   Outlook integration: Implemented
-   AML integration: Implemented
-   Other integrations: Stubbed
-   Auth & RBAC: Production-ready
-   Docker setup: Production-ready

------------------------------------------------------------------------

## 👨‍💻 Maintained By

Company Bureau Engineering Team
