# CTSO Management System (CMS) — Enterprise Operational Platform

Platform manajemen operasional dan penjadwalan roster terpusat untuk tim **CTSO (Central Technical Service Operations)**.

---

## 🏗️ Arsitektur Stack (Full Stack Native — Mirip RMS)

| Komponen | Teknologi | Keterangan |
|---|---|---|
| **Frontend** | React 18 + TypeScript + Tailwind CSS | Vite build di Port **8080** |
| **Backend API** | Python FastAPI + Uvicorn | Port **8001** (Systemd service) |
| **Database** | PostgreSQL (`cms_db`) | Localhost:5432 (Clean / Kosong awal) |
| **Web Server** | Nginx Reverse Proxy | Static SPA + Reverse Proxy `/api/` |
| **Service Manager** | systemd (`cms-backend.service`) | Auto-restart on failure |
| **Target OS** | Debian GNU/Linux 11/12/13 | Siap jalan berdampingan dengan RMS |

---
