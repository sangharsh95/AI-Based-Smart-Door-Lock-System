const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const AccessLog = require('../models/AccessLog');
const { findBestMatch } = require('../utils/faceMath');
const nodemailer = require('nodemailer');
const mqtt = require('mqtt');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

const mqttClient = mqtt.connect('mqtt://broker.emqx.io:1883');
mqttClient.on('connect', () => console.log('MQTT Connected'));

// Helper: send threat alert email to admin (with optional webcam JPEG snapshot)
function sendAdminThreatEmail(subject, body, snapshotDataUrl = null) {
  const recipient = process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
  if (!process.env.EMAIL_USER || !recipient) return;

  const mailOptions = {
    from: `"SmartLock Security" <${process.env.EMAIL_USER}>`,
    to: recipient,
    subject: `🚨 SmartLock THREAT ALERT: ${subject}`,
    text: `SmartLock Enterprise — Automated Security Alert\n\n${body}\n\nTimestamp: ${new Date().toLocaleString()}\nSystem: SmartLock Enterprise Edge-AI\n\nPlease check the Admin Dashboard immediately.`
  };

  if (typeof snapshotDataUrl === 'string' && snapshotDataUrl.startsWith('data:image/')) {
    const base64Data = snapshotDataUrl.split(',')[1];
    if (base64Data) {
      mailOptions.attachments = [{
        filename: `threat_snapshot_${Date.now()}.jpg`,
        content: Buffer.from(base64Data, 'base64'),
        contentType: 'image/jpeg'
      }];
    }
  }

  transporter.sendMail(mailOptions).catch(err => console.error('Admin threat email failed:', err));
}

function sanitizeSnapshot(snapshot, fallbackTag) {
  if (typeof snapshot === 'string' && snapshot.startsWith('data:image/') && snapshot.length < 500000) {
    return snapshot;
  }
  return fallbackTag;
}

function triggerDoorUnlock(userName, isPanic = false) {
  const payload = JSON.stringify({ action: 'unlock', user: userName, timestamp: new Date().toISOString(), panic: isPanic });
  mqttClient.publish('btech/smarthome/door/unlock', payload);
  console.log(`Door unlocked for ${userName} (Panic: ${isPanic})`);
}

function isWithinSchedule(startStr, endStr) {
  if (!startStr || !endStr) return true;
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const parseTime = (str) => { const [h, m] = str.split(':').map(Number); return h * 60 + m; };
  return currentMinutes >= parseTime(startStr) && currentMinutes <= parseTime(endStr);
}

// ROUTE 1: Face verification
router.post('/', async (req, res) => {
  try {
    const { embedding } = req.body;
    if (!embedding || embedding.length !== 128) return res.status(400).json({ error: 'Invalid embedding' });
    const allUsers = await User.find({});
    const { user: matchedUser, confidence } = findBestMatch(embedding, allUsers);
    let access_status = 'Denied - Unknown';
    if (matchedUser) {
      if (matchedUser.admin_approved) {
        const is_expired = matchedUser.access_expires_at && new Date() > matchedUser.access_expires_at;
        const isScheduled = isWithinSchedule(matchedUser.allowed_start_time, matchedUser.allowed_end_time);
        if (is_expired) access_status = 'Denied - Expired';
        else if (!isScheduled) access_status = 'Denied - Outside Schedule';
        else access_status = 'Granted';
      } else {
        access_status = 'Denied - Unapproved';
      }
    }
    res.json({ access: access_status, user_id: matchedUser ? matchedUser._id : null, user_name: matchedUser ? matchedUser.name : 'Unknown', confidence });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ROUTE 2: Generate OTP (FIX 1: crypto.randomInt, FIX 3: bcrypt hash, FIX 4: lockout check)
router.post('/init-otp', async (req, res) => {
  try {
    const { user_id } = req.body;
    if (!user_id) return res.status(400).json({ error: 'user_id is required' });
    const user = await User.findById(user_id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // FIX 4: Block if currently locked out
    if (user.otp_locked_until && new Date() < user.otp_locked_until) {
      const secondsLeft = Math.ceil((user.otp_locked_until - new Date()) / 1000);
      return res.status(429).json({ error: `Too many failed attempts. Try again in ${secondsLeft} seconds.` });
    }

    // FIX 1: Cryptographically secure OTP (not Math.random)
    const otp = crypto.randomInt(100000, 999999).toString();

    // FIX 3: Hash OTP with bcrypt before saving - never store plaintext
    const otpHash = await bcrypt.hash(otp, 10);
    user.current_otp = otpHash;
    user.otp_expires_at = new Date(Date.now() + 5 * 60000);
    user.otp_attempts = 0;
    user.otp_locked_until = null;
    await user.save();

    console.log('\n======================================');
    console.log(`[2FA OTP GENERATED] User: ${user.name}`);
    console.log(`OTP CODE (dev terminal only): ${otp}`);
    console.log('======================================\n');

    if (process.env.EMAIL_USER && user.email) {
      transporter.sendMail({
        from: `"SmartLock System" <${process.env.EMAIL_USER}>`,
        to: user.email,
        subject: `Your 2FA Unlock Code: ${otp}`,
        text: `Hello ${user.name},\n\nYour Two-Factor Authentication code is: ${otp}\nThis code will expire in 5 minutes.\n\nIf you did not request this, contact the administrator immediately.`
      }).catch(err => console.error('OTP Email failed:', err));
    }

    res.json({ success: true, message: 'OTP sent to registered email' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ROUTE 3: Unlock (FIX 3: bcrypt compare, FIX 4: rate limiting, FIX 5: server-side panic)
router.post('/unlock', async (req, res) => {
  try {
    const { user_id, confidence, otp, emotion_scores, snapshot } = req.body;
    const io = req.app.get('io');
    if (!user_id) return res.status(400).json({ error: 'user_id is required' });
    const user = await User.findById(user_id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // FIX 4: Block rate-limited accounts
    if (user.otp_locked_until && new Date() < user.otp_locked_until) {
      const secondsLeft = Math.ceil((user.otp_locked_until - new Date()) / 1000);
      return res.status(429).json({ error: `Account locked. Try again in ${secondsLeft} seconds.` });
    }

    // FIX 5: SERVER-SIDE panic detection from emotion scores (not client flag)
    // FEARFUL = coercion → unlock silently with panic alert
    // ANGRY = aggression → deny access, keep door locked
    let isPanic = false;
    let isAggressive = false;
    if (emotion_scores && typeof emotion_scores === 'object') {
      const fearScore = Number(emotion_scores.fearful || emotion_scores.fear || 0);
      const angerScore = Number(emotion_scores.angry || emotion_scores.anger || 0);
      isPanic = fearScore > 0.38;
      isAggressive = angerScore > 0.40;
    }

    // AGGRESSION at OTP stage → deny and lock
    if (isAggressive) {
      const safeSnap = sanitizeSnapshot(snapshot, 'aggressive_otp');
      const payload = JSON.stringify({ action: 'lock', threat: 'aggression', timestamp: new Date().toISOString() });
      mqttClient.publish('btech/smarthome/door/unlock', payload);
      const log = await AccessLog.create({ user_id: user._id, user_name: user.name, camera_id: 'react_webcam', confidence, access_status: 'THREAT DETECTED - Aggressive at OTP Stage', snapshot: safeSnap });
      io.emit('new_log', log);
      io.emit('panic_alarm', log);
      sendAdminThreatEmail(
        'Aggressive Behavior at OTP Stage',
        `Threat Type: AGGRESSIVE BEHAVIOR\nUser: ${user.name}\nAction Taken: Access DENIED — Door remains LOCKED.`,
        safeSnap
      );
      console.log(`\n🚨 AGGRESSION THREAT: Access denied for ${user.name}\n`);
      return res.json({ success: false, threat: true, error: 'Access denied - threat detected' });
    }

    if (isPanic) {
      const safeSnap = sanitizeSnapshot(snapshot, 'fear_detected');
      triggerDoorUnlock(user.name, true);
      const log = await AccessLog.create({ user_id: user._id, user_name: user.name, camera_id: 'react_webcam', confidence, access_status: 'Granted - SILENT PANIC ALARM (Coercion Detected)', snapshot: safeSnap });
      io.emit('new_log', log);
      io.emit('panic_alarm', log);
      sendAdminThreatEmail(
        'Duress / Coercion Detected (Silent Panic)',
        `Threat Type: DURESS / COERCION (Fearful Expression)\nUser: ${user.name}\nAction Taken: Silent unlock granted to protect user — verify on-site immediately.`,
        safeSnap
      );
      console.log(`\n🚨 COERCION ALERT: Silent unlock for ${user.name} — admin notified\n`);
      return res.json({ success: true, is_panic: true });
    }

    if (!otp) return res.status(400).json({ error: 'OTP is required' });

    // FIX 3: Compare submitted OTP against stored bcrypt hash
    const isOtpValid = user.current_otp ? await bcrypt.compare(otp, user.current_otp) : false;

    if (!isOtpValid) {
      // FIX 4: Increment counter, lock after 3 failures
      user.otp_attempts = (user.otp_attempts || 0) + 1;
      if (user.otp_attempts >= 3) {
        user.otp_locked_until = new Date(Date.now() + 10 * 60000);
        user.current_otp = null;
        user.otp_attempts = 0;
        await user.save();
        const log = await AccessLog.create({ user_id: user._id, user_name: user.name, camera_id: 'react_webcam', confidence, access_status: 'Denied - OTP Brute-Force Lockout', snapshot: 'rate_limited' });
        io.emit('new_log', log);
        return res.status(429).json({ error: 'Too many incorrect attempts. Account locked for 10 minutes.' });
      }
      await user.save();
      const attemptsLeft = 3 - user.otp_attempts;
      const log = await AccessLog.create({ user_id: user._id, user_name: user.name, camera_id: 'react_webcam', confidence, access_status: 'Denied - Invalid OTP', snapshot: 'failed_2fa' });
      io.emit('new_log', log);
      return res.json({ success: false, error: `Invalid OTP. ${attemptsLeft} attempt(s) remaining.` });
    }

    // Check OTP expiry
    if (new Date() > user.otp_expires_at) {
      user.current_otp = null;
      user.otp_attempts = 0;
      await user.save();
      return res.json({ success: false, error: 'OTP expired. Please request a new one.' });
    }

    // Success - clear OTP immediately (one-time use only)
    user.current_otp = null;
    user.otp_attempts = 0;
    user.otp_locked_until = null;
    await user.save();

    triggerDoorUnlock(user.name, false);
    const log = await AccessLog.create({ user_id: user._id, user_name: user.name, camera_id: 'react_webcam', confidence, access_status: 'Granted - 2FA Verified', snapshot: 'success' });
    io.emit('new_log', log);
    res.json({ success: true });

  } catch (error) {
    console.error('Unlock error:', error);
    res.status(500).json({ error: 'Unlock failed' });
  }
});

// ROUTE 4: Threat logging (multiple faces / aggressive expression — called by frontend directly)
router.post('/threat', async (req, res) => {
  try {
    const io = req.app.get('io');
    const { threat_type, face_count, emotion_scores, snapshot } = req.body;

    let status_msg = '';
    if (threat_type === 'MULTIPLE_FACES') {
      status_msg = `THREAT DETECTED - Multiple Faces (${face_count} faces in frame)`;
    } else if (threat_type === 'AGGRESSIVE_EXPRESSION') {
      const a = emotion_scores?.angry?.toFixed(2) ?? '?';
      const d = emotion_scores?.disgusted?.toFixed(2) ?? '?';
      status_msg = `THREAT DETECTED - Aggressive Behavior (angry: ${a}, disgusted: ${d})`;
    } else {
      status_msg = `THREAT DETECTED - ${threat_type}`;
    }

    const safeSnap = sanitizeSnapshot(snapshot, String(threat_type || 'threat').toLowerCase());

    // Publish LOCK command (not unlock)
    const payload = JSON.stringify({ action: 'lock', threat: threat_type, timestamp: new Date().toISOString() });
    mqttClient.publish('btech/smarthome/door/unlock', payload);

    // Log threat (no user_id — person not yet identified)
    const log = await AccessLog.create({
      user_id: null,
      user_name: 'UNKNOWN — THREAT',
      camera_id: 'react_webcam',
      confidence: 0,
      access_status: status_msg,
      snapshot: safeSnap
    });

    io.emit('new_log', log);
    io.emit('panic_alarm', log);

    sendAdminThreatEmail(
      threat_type === 'MULTIPLE_FACES' ? 'Multiple Faces Detected' : 'Aggressive Behavior Detected',
      `Threat Type: ${threat_type}\nDetails: ${status_msg}\nAction Taken: Access DENIED — Door remains LOCKED.`,
      safeSnap
    );

    console.log(`\n🚨 THREAT ALERT: ${status_msg}\n`);
    res.json({ success: true, threat_logged: true });
  } catch (err) {
    console.error('Threat log error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
