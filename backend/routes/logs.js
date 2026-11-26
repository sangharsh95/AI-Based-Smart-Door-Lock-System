const express = require('express');
const router = express.Router();
const AccessLog = require('../models/AccessLog');
const { authMiddleware } = require('./admin');

router.get('/', authMiddleware, async (req, res) => {
  try {
    const logs = await AccessLog.find({}).sort('-createdAt').limit(50);
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Clear all logs - must be BEFORE /:id to avoid route conflict
router.delete('/clear/all', authMiddleware, async (req, res) => {
  try {
    await AccessLog.deleteMany({});
    const io = req.app.get('io');
    if (io) io.emit('logs_cleared');
    res.json({ success: true, message: 'All logs cleared' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete single log entry
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    await AccessLog.findByIdAndDelete(req.params.id);
    const io = req.app.get('io');
    if (io) io.emit('log_deleted', req.params.id);
    res.json({ success: true, message: 'Log deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;

