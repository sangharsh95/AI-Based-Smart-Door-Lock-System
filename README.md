# AI-Based Smart Door Lock System

A smart door lock web application built with the MERN stack, browser-based face recognition (`face-api.js`), blink liveness detection, 2FA OTP verification, and MQTT hardware integration.

## Features

- **Face Recognition:** Extracts 128-D face embeddings in the browser using `face-api.js` (SSD MobileNet V1 + 68-point landmarks) and matches them against registered users in MongoDB.
- **Liveness Detection:** Uses Eye Aspect Ratio (EAR) to verify a real eye blink before proceeding, preventing photo spoofing.
- **Emotion & Threat Detection:**
  - Detects **multiple faces** in frame or **aggressive expressions** (`angry`, `disgusted`), denies access, keeps the door locked via MQTT, captures a webcam snapshot, and alerts the admin.
  - Detects **duress/coercion** (`fearful`), unlocks silently to protect the user, and triggers a silent panic alarm on the admin dashboard and via email.
- **Two-Factor Authentication (2FA):** Sends a 6-digit OTP (hashed with `bcrypt` and rate-limited to 3 attempts) to the user's registered email before unlocking.
- **Admin Dashboard:** Real-time activity feed via Socket.io, user approval with time-based access schedules, remote unlock/lockdown controls, threat snapshot viewer, and CSV log export.
- **IoT Hardware Support:** Publishes lock/unlock JSON payloads to the `btech/smarthome/door/unlock` MQTT topic for ESP32 / microcontroller integration.

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS, Recharts, Socket.io-client, `face-api.js`
- **Backend:** Node.js, Express, Socket.io, MQTT, Nodemailer / Brevo API
- **Database:** MongoDB (Mongoose)
- **Auth & Security:** JWT, `bcryptjs`, `crypto.randomInt`

## Local Setup

### 1. Backend
```bash
cd backend
npm install
```
Create a `.env` file in `backend/`:
```env
MONGO_URI=mongodb://localhost:27017/smartlock
JWT_SECRET=your_jwt_secret
EMAIL_USER=your_gmail@gmail.com
EMAIL_PASS=your_gmail_app_password
ADMIN_EMAIL=admin_email@gmail.com
```
Start the backend:
```bash
npm start
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

## Default Admin Login
- **Username:** `admin`
- **Password:** `admin123`

## MQTT Payload Example
Topic: `btech/smarthome/door/unlock`
```json
{
  "action": "unlock",
  "user": "John Doe",
  "timestamp": "2026-11-26T10:00:00.000Z",
  "panic": false
}
```
