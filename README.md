# Enterprise Solar Monitoring Platform

An enterprise-scale solar monitoring platform built to monitor, analyze, and manage multiple solar power plants from a centralized web dashboard.

The platform combines a modern **Next.js frontend**, **NestJS backend**, and a **Python-based telemetry collector** to provide real-time monitoring, historical analytics, production insights, and secure enterprise access management.

---

## Overview

This project was developed as an enterprise solution for monitoring multiple solar power plants through a centralized dashboard.

The platform enables operators to:

- Monitor real-time telemetry
- Analyze historical production data
- Compare plant performance
- Monitor plant health
- Visualize operational KPIs
- Manage users through secure role-based access

The application was designed to scale from monitoring a single solar plant to supporting multiple plants through isolated database connectivity.

---

## Architecture

```
                   Solar Inverters
                          │
                          ▼
             Python Telemetry Collector
                          │
                          ▼
                NestJS Backend APIs
                          │
                          ▼
                MongoDB Plant Databases
                          │
                          ▼
             Next.js Enterprise Dashboard
```

---

## Key Features

- Multi-Plant Monitoring
- Real-time Telemetry Dashboard
- Historical Analytics & Reporting
- Production Monitoring
- Plant Health Monitoring
- Plant Performance Comparison
- Interactive Data Visualization
- JWT Authentication
- Role-Based Access Control (RBAC)
- RESTful APIs
- MongoDB Aggregation Pipelines
- Python Telemetry Integration
- Responsive Enterprise Dashboard

---

## Repository Structure

```
enterprise-solar-monitoring-platform/
│
├── frontend/
│   └── Next.js Application
│
├── backend/
│   └── NestJS REST APIs
│
├── collector-service/
│   └── Python Telemetry Collector
│
└── README.md
```

---

## Technology Stack

### Frontend

- Next.js
- React.js
- Tailwind CSS
- Chart.js
- AmCharts
- Axios

### Backend

- NestJS
- Node.js
- TypeScript
- MongoDB
- Mongoose
- JWT Authentication
- Passport.js

### Data Collection

- Python
- Python Shell

### Additional Technologies

- REST APIs
- MongoDB Aggregation Pipelines
- Role-Based Access Control (RBAC)

---

## My Contributions

During development, I contributed to the platform by:

- Scaling the platform from monitoring a single solar plant to supporting multiple plants through isolated database connectivity.
- Developing backend modules for analytics, production monitoring, authentication, authorization, and reporting.
- Building reusable frontend dashboards and enterprise UI components using Next.js.
- Designing MongoDB aggregation pipelines for historical analytics and reporting.
- Integrating frontend and backend services through REST APIs.
- Developing interactive dashboards for production monitoring, plant health, and performance analytics.
- Optimizing backend APIs and frontend workflows for enterprise-scale monitoring.

---

## Project Highlights

- Enterprise-scale architecture
- Multi-plant monitoring platform
- Real-time telemetry visualization
- Historical reporting & analytics
- Interactive dashboard experience
- Secure authentication & authorization
- Component-based frontend architecture
- Modular backend architecture
- Separate database connectivity for multiple plants
- Python-based telemetry processing

---

## Getting Started

Clone the repository:

```bash
git clone https://github.com/<your-username>/enterprise-solar-monitoring-platform.git
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

### Backend

```bash
cd backend
npm install
npm run start:dev
```

### Collector Service

```bash
cd collector-service

# Install dependencies

# Configure environment variables

# Start the telemetry collector
```

---

## Disclaimer

This repository is a **portfolio edition** of a production enterprise application.

To protect client confidentiality, the public version excludes client branding, production databases, environment variables, sensitive configuration, proprietary infrastructure, and live telemetry data.

Some functionality requiring production services has been intentionally removed.

---

## License

This repository is provided for portfolio and educational purposes only.
