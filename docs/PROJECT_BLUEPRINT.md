# STACKSCAN
# Complete Project Blueprint

**Version:** 1.0  
**Project Type:** Full-Stack Web Application  
**Development Methodology:** Agile / Incremental Development

---

# 1. PROJECT OVERVIEW

## 1.1 Description

StackScan is a technology stack detection platform that identifies technologies, frameworks, libraries, programming languages and tools used by websites and public GitHub repositories.

Users can initiate scans through:

1. Website URL input.
2. Chrome browser extension.
3. Public GitHub repository URL.

StackScan analyzes available technical evidence and generates detailed reports containing detected technologies, versions when reliably identifiable, confidence levels and supporting evidence.

## 1.2 Problem Statement

Identifying the technologies behind websites and software projects manually requires inspecting HTML, HTTP headers, dependencies and source code. This process can be time-consuming and requires technical knowledge.

StackScan aims to automate this process using a centralized fingerprint-based detection engine.

## 1.3 Objectives

- Detect website technologies.
- Analyze public GitHub repositories.
- Provide one-click scanning through a Chrome extension.
- Identify versions when reliable evidence exists.
- Calculate evidence-based confidence scores.
- Explain detections through supporting evidence.
- Provide a visual dashboard.
- Maintain scan history.
- Generate downloadable PDF reports.

---

# 2. FINAL TECHNOLOGY STACK

| Layer | Technology |
|---|---|
| Frontend | React + TypeScript |
| Build tool | Vite |
| Styling | Tailwind CSS |
| Backend | Node.js + TypeScript |
| Framework | Fastify |
| Database | PostgreSQL |
| ORM | Prisma |
| Queue | Redis + BullMQ |
| Browser automation | Playwright (later phase) |
| Extension | Chrome Manifest V3 |
| Authentication | Google OAuth |
| GitHub integration | GitHub REST API |
| Testing | Vitest |
| Deployment | Docker Compose + free-tier hosting |

Use a modular monolithic architecture. Avoid unnecessary technologies and microservices.

---

# 3. PRODUCT FEATURES

## Website Scanner

- Accept a website URL.
- Inspect HTTP headers.
- Analyze HTML.
- Inspect JavaScript and CSS resources.
- Identify technology fingerprints.
- Detect versions when reliable.

MVP scope: Single-page static HTTP inspection.

## GitHub Analyzer

- Accept public GitHub repository URLs.
- Retrieve repository data using GitHub REST API.
- Analyze configuration and dependency files.
- Inspect selected source files.
- Detect frameworks, libraries and programming languages.

No private repository support in the MVP.

## Chrome Extension

- Chrome Manifest V3.
- Read the currently active website URL.
- User manually initiates the scan.
- Send URL to StackScan backend.
- Open the completed report in the dashboard.

Keep permissions minimal.

## Fingerprint Engine

- Rule-based detection.
- Centralized fingerprint catalogue.
- Shared by website scanner and GitHub analyzer.
- Version extraction.
- Evidence-based confidence scoring.

Initial target: 20–30 technologies.

## Dashboard

- Recent scans.
- Technology summaries.
- Scan history.
- Detailed reports.
- Confidence indicators.
- Evidence panels.
- PDF export.

## Authentication

- Guest scanning without registration.
- Optional Google login.
- Registered users have persistent scan history.
- Guest IDs are stored locally and used only for history association.

## Report Export

Generate PDF reports containing:
- Target information.
- Scan date.
- Detected technologies.
- Versions.
- Confidence levels.
- Supporting evidence.

---

# 4. SYSTEM ARCHITECTURE

The system consists of:

1. React frontend.
2. Chrome extension.
3. Fastify backend.
4. Website scanner.
5. GitHub analyzer.
6. Fingerprint engine.
7. Background workers.
8. PostgreSQL.
9. Redis.

## Processing Workflow

1. User initiates a scan.
2. Fastify validates the request.
3. A scan record is created in PostgreSQL.
4. BullMQ schedules the job.
5. Background worker performs analysis.
6. Evidence is normalized.
7. Fingerprint engine identifies technologies.
8. Versions and confidence scores are calculated.
9. Detections and evidence are saved.
10. Frontend polls for status.
11. User views the report.

Both scanners must use the same fingerprint engine.

---

# 5. DATABASE DESIGN

Use PostgreSQL and Prisma ORM.

## Required Models

### User
- id
- email
- name
- googleId
- createdAt
- updatedAt

### Scan
- id
- userId (nullable)
- guestId (nullable)
- target
- scanType
- status
- startedAt
- completedAt
- createdAt

### Technology
- id
- name
- slug
- description
- website
- createdAt

### Category
- id
- name
- description

### Subcategory
- id
- categoryId
- name

### TechnologyCategory
- technologyId
- categoryId
- subcategoryId (nullable)

### Fingerprint
- id
- technologyId
- name
- type
- source
- configuration (JSON)
- enabled
- createdAt
- updatedAt

### Detection
- id
- scanId
- technologyId
- detectedVersion
- confidenceScore
- confidenceLevel
- createdAt

### Evidence
- id
- detectionId
- fingerprintId (nullable)
- evidenceType
- source
- description
- matchedValue
- createdAt

## Database Rules

- Every scan must belong to exactly one owner type: registered user or guest.
- Every detection references a technology.
- Every detection may have multiple evidence records.
- Every technology may have multiple fingerprints.
- Use foreign keys and indexes.
- Use enums for scan types and statuses.
- Store flexible fingerprint configurations as JSON.
- Delete scan records and associated evidence after 30 days.
- Preserve global technology and fingerprint records.

---

# 6. FINGERPRINT ENGINE

Implement a centralized rule-based detection engine.

Supported fingerprint types:

1. HTTP header patterns.
2. HTML patterns.
3. JavaScript global variables.
4. Script resource patterns.
5. CSS resource patterns.
6. Dependency manifest patterns.
7. Source-code import patterns.
8. Framework configuration patterns.

Use normalized evidence so both scanners can feed the same engine.

## Version Detection

- Detect versions only when reliable evidence exists.
- Never invent a version.
- Support unknown versions.
- Identify conflicting version evidence.

## Confidence Scoring

Use configurable evidence weights.

Display:
- High.
- Medium.
- Low.

Scores are heuristic indicators, not statistical probabilities.

Avoid counting duplicate or correlated evidence as independent proof.

## Initial Technology Targets

React, Next.js, Vue, Angular, Svelte, WordPress, Bootstrap, Tailwind CSS, jQuery, Express, NestJS, Django, Flask, Laravel, Spring Boot, PostgreSQL, MySQL, MongoDB, Redis, Firebase, Vite, Webpack, Node.js, PHP, Python and Java.

Only report technologies supported by implemented and tested detection rules.

---

# 7. DEVELOPMENT PHASES

## PHASE 0 — Planning

- Requirements.
- Technology selection.
- Architecture.
- Project documentation.
- Repository initialization.

**Deliverable:** Project specification.

## PHASE 1 — Project Setup

- Monorepo.
- React + Vite.
- Fastify + TypeScript.
- Docker Compose.
- PostgreSQL.
- Redis.
- Prisma.
- Health endpoint.

**Deliverable:** Running development environment.

## PHASE 2 — Database

- Prisma schema.
- Database relationships.
- Migrations.
- Indexes.
- Seed data.
- Tests.

**Deliverable:** Working database.

## PHASE 3 — Fingerprint Engine

- Fingerprint format.
- Matching engine.
- Evidence normalization.
- Version extraction.
- Confidence scoring.
- Initial fingerprint collection.

**Deliverable:** Tested detection engine.

## PHASE 4 — Website Scanner

- URL validation.
- Secure HTTP fetching.
- Header inspection.
- HTML inspection.
- Resource inspection.
- Evidence extraction.
- Detection engine integration.

**Deliverable:** Working website scanner.

## PHASE 5 — GitHub Analyzer

- GitHub URL validation.
- REST API integration.
- Repository metadata.
- Configuration analysis.
- Source-code analysis.
- File filtering.
- Detection engine integration.

**Deliverable:** Working public repository analyzer.

## PHASE 6 — Background Processing

- Redis.
- BullMQ.
- Job creation.
- Background workers.
- Scan lifecycle.
- Polling API.
- Retry handling.
- Caching.

**Deliverable:** Asynchronous scan processing.

## PHASE 7 — Frontend

- Landing page.
- Dashboard.
- Scan interface.
- Scan progress.
- Technology reports.
- Evidence panels.
- History.
- Responsive layout.

**Deliverable:** Functional web application.

## PHASE 8 — Chrome Extension

- Manifest V3.
- Popup interface.
- Active tab URL.
- Scan initiation.
- Dashboard navigation.

**Deliverable:** Working Chrome extension.

## PHASE 9 — Authentication and Reports

- Google OAuth.
- User management.
- Guest history.
- User-specific history.
- PDF export.

**Deliverable:** Account and reporting system.

## PHASE 10 — Testing and QA

- Unit tests.
- Integration tests.
- Detection accuracy.
- Precision and recall.
- Security testing.
- Performance testing.

**Deliverable:** Tested application.

## PHASE 11 — Deployment

- Docker configuration.
- Environment variables.
- HTTPS.
- Database migrations.
- Logging.
- Health checks.
- Free-tier deployment.
- Final documentation.

**Deliverable:** Deployable StackScan application.

---

# 8. SECURITY REQUIREMENTS

Security must be implemented throughout development.

## Website scanner

- SSRF protection.
- Private IP and localhost blocking.
- DNS resolution checks.
- DNS rebinding protection.
- Redirect validation.
- Timeouts.
- Response-size limits.
- Restricted outbound ports and destinations.

## GitHub analyzer

- API rate-limit handling.
- File-size limits.
- File-count limits.
- Safe file processing.

## Backend

- Input validation.
- Authentication and authorization.
- Rate limiting.
- Secure secrets management.
- Error handling.

---

# 9. TESTING REQUIREMENTS

Build tests alongside features.

Test:
- Fingerprint matching.
- Version extraction.
- Confidence scoring.
- URL validation.
- Website scanning.
- GitHub analysis.
- Queue processing.
- Database relationships.
- Authentication.
- Report generation.

Maintain a collection of known websites and public repositories for detection accuracy testing.

Measure precision, recall, false positives and false negatives.

---

# 10. DEVELOPMENT RULES

1. Work phase by phase.
2. Do not skip phases.
3. Break phases into executable steps.
4. Explain implementation decisions.
5. Inspect existing code before changing it.
6. Provide exact terminal commands.
7. Test each feature.
8. Fix errors before proceeding.
9. Maintain documentation.
10. Recommend meaningful Git commits.
11. Do not introduce unnecessary dependencies.
12. Do not claim untested functionality works.
13. Do not mark incomplete work as completed.
14. Wait for approval before starting the next phase.

---

# 11. UI/UX DESIGN REQUIREMENTS

StackScan must look like a premium developer tool.

Design references:
- Linear.
- Vercel.
- Raycast.

These are inspiration, not templates to copy.

## Visual Identity

Dark-first, minimal, sophisticated and technical.

Suggested palette:

- Background: #101113
- Secondary surface: #191B1F
- Elevated surface: #202227
- Primary text: #E8E9EC
- Secondary text: #92959E
- Border: #2B2D33
- Accent: #8B9DFF

Typography:
- Inter or Geist.
- JetBrains Mono for technical values.

## Design Rules

- Intentional whitespace.
- Thin neutral borders.
- Minimal shadows.
- Consistent spacing.
- Clear typography hierarchy.
- Compact badges.
- Clean tables.
- Restrained animations.
- Responsive layouts.
- Accessible contrast.

## Strictly Avoid

- Generic AI-generated SaaS layouts.
- Excessive gradients.
- Glassmorphism.
- Glowing cards.
- Oversized rounded cards.
- Excessive charts.
- Random illustrations.
- Decorative icons without purpose.
- Fake metrics.
- Repetitive card grids.
- Unnecessary animations.

Design each page intentionally during implementation. Do not postpone design quality until the end.

---

# 12. DEFINITION OF SUCCESS

The MVP is successful when:

1. Website scanning works.
2. Public GitHub scanning works.
3. Chrome extension initiates scans.
4. Technologies are identified correctly.
5. Versions are reported when reliable.
6. Confidence scores are displayed.
7. Supporting evidence is available.
8. Reports are generated.
9. Scan history works.
10. Google authentication works.
11. PDF export works.
12. Tests pass.
13. Security controls are implemented.
14. Application can be deployed.

**Core principle: Build incrementally, test continuously, document everything and maintain a sophisticated professional user experience.**
