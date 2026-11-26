const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const mqtt = require('mqtt');
const Admin = require('../models/Admin');
const AccessLog = require('../models/AccessLog');

const mqttClient = mqtt.connect('mqtt://broker.emqx.io:1883');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback_dev_only_secret_change_in_production';

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const admin = await Admin.findOne({ username });
    
    if (!admin) return res.status(401).json({ error: 'Invalid credentials' });
    
    const isMatch = await admin.comparePassword(password);
    if (!isMatch) return res.status(401).json({ error: 'Invalid credentials' });
    
    const token = jwt.sign({ id: admin._id, username: admin.username }, JWT_SECRET, { expiresIn: '1d' });
    res.json({ token, username: admin.username });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Middleware to verify JWT
const authMiddleware = (req, res, next) => {
  const token = req.header('Authorization')?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access denied. No token provided.' });
  
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.admin = decoded;
    next();
  } catch (ex) {
    res.status(401).json({ error: 'Invalid token.' });
  }
};

// Manual IoT Remote Door Trigger
router.post('/remote-unlock', authMiddleware, async (req, res) => {
  try {
    const { action = 'unlock', duration = 5 } = req.body;
    const io = req.app.get('io');
    const isLockdown = action === 'lockdown';
    const adminName = req.admin?.username || 'Admin';

    // Publish real MQTT command so physical lock responds
    const payload = JSON.stringify({
      action: isLockdown ? 'lock' : 'unlock',
      user: `Admin Manual (${adminName})`,
      timestamp: new Date().toISOString()
    });
    mqttClient.publish('btech/smarthome/door/unlock', payload);

    // Persist manual action in MongoDB
    const log = await AccessLog.create({
      user_id: null,
      user_name: `[Admin Manual: ${adminName}]`,
      camera_id: 'admin_console',
      confidence: 1,
      access_status: isLockdown ? 'EMERGENCY LOCKDOWN' : 'Granted (Manual Override)',
      snapshot: isLockdown ? 'manual_lockdown' : 'manual_unlock'
    });

    // Broadcast status to clients
    if (io) {
      io.emit('door_status', {
        status: isLockdown ? 'LOCKDOWN' : 'UNLOCKED',
        by: adminName,
        duration
      });
      io.emit('new_log', log);
    }

    res.json({ success: true, message: `Remote action ${action} executed.` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = { router, authMiddleware };


