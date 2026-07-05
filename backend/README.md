# Enterprise Solar Monitoring Platform (Backend)

Backend services for an enterprise-scale solar monitoring platform built with NestJS, designed to monitor multiple solar power plants through isolated plant databases, real-time telemetry processing, analytics, and secure role-based access control.

---

## Overview

This backend powers a centralized monitoring platform capable of managing and analyzing data from multiple solar power plants.

It provides secure APIs for authentication, production monitoring, health monitoring, analytics, KPI calculations, and historical reporting while supporting separate databases for individual plants.

---

## Key Features

- Multi-Plant Monitoring
- Plant-specific Database Connectivity
- Real-time Telemetry Processing
- Historical Analytics & Reporting
- Production Monitoring
- Plant Health Monitoring
- KPI Calculations
- Dashboard APIs
- JWT Authentication
- Role-Based Access Control (RBAC)
- MongoDB Aggregation Pipelines
- Python Integration
- RESTful APIs
- Scalable Module-based Architecture

---

## Tech Stack

### Backend

- NestJS
- TypeScript
- Node.js

### Database

- MongoDB
- Mongoose
- PostgreSQL

### Authentication

- JWT
- Passport.js

### Integrations

- Python Shell
- REST APIs

### Other

- Class Validator
- Axios
- Date-fns
- Luxon
- Moment.js

---

## Project Structure

```
src/
├── auth/
├── dashboard/
├── analysis/
├── production/
├── health/
├── kpis/
├── poweranalytics/
├── solaranalytics/
├── sld/
├── users/
├── roles/
├── privileges/
├── plantname/
├── utilities/
└── config/
```

---

## My Contributions

During development, I contributed to the platform by:

- Developing backend modules for analytics, production monitoring, health monitoring, KPIs, and authentication
- Implementing secure JWT authentication and role-based authorization
- Building scalable REST APIs for enterprise monitoring
- Implementing multi-plant database connectivity
- Designing MongoDB aggregation pipelines for analytics and reporting
- Integrating Python-based services for data processing workflows
- Developing reusable service layers and business logic
- Optimizing backend performance for large-scale plant monitoring

---

## Architecture Highlights

- Modular NestJS architecture
- Separate database support for multiple plants
- Layered service architecture
- RESTful API design
- Secure authentication & authorization
- Analytics-focused data aggregation
- Python service integration

---

## Getting Started

Install dependencies

```bash
npm install
```

Run the development server

```bash
npm run start:dev
```

Build the project

```bash
npm run build
```

Run production

```bash
npm run start:prod
```

---

## Disclaimer

This repository is a **portfolio edition** of a production enterprise application.

To protect client confidentiality, the public version excludes:

- Client branding
- Production infrastructure
- Sensitive configuration
- Environment variables
- Production databases
- Proprietary business logic where applicable

Some functionality requiring live production data or external services has been intentionally omitted.

---

## License

This repository is provided for portfolio and educational purposes only.
