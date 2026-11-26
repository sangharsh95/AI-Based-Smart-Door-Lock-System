const express = require('express');
const router = express.Router();
const User = require('../models/User');
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});
const { authMiddleware } = require('./admin');

// Public: Register
router.post('/register', async (req, res) => {
  try {
    const { name, mobile, email, address, purpose, embeddings, images_json, profile_image } = req.body;
    
    if (!name || !mobile || !embeddings) {
      return res.status(400).json({ detail: "Missing required fields" });
    }

    const phone_email = name.toLowerCase().replace(/\s/g, '') + '@smartlock.local';

    const newUser = new User({
      name, mobile, email, address, purpose, phone_email,
      embeddings, images_json, profile_image,
      registration_status: 'pending',
      admin_approved: false
    });

    await newUser.save();
    
    // Emit real-time event to Admin
        req.app.get('io').emit('new_user', newUser);

    // Send email to Admin
    const adminRecipient = process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
    if (process.env.EMAIL_USER && adminRecipient) {
      transporter.sendMail({
        from: `"SmartLock System" <${process.env.EMAIL_USER}>`,
        to: adminRecipient,
        subject: `🚨 New Registration Approval Required: ${name}`,
        html: `
          <div style="font-family: sans-serif; padding: 20px; background-color: #f8fafc; border-radius: 10px; max-width: 500px; text-align: center;">
            <h2 style="color: #0f172a;">🚨 Access Request</h2>
            <p>A new user has requested biometric access to the Smart Door Lock.</p>
            
            <img src="cid:user_profile" style="width: 150px; height: 150px; border-radius: 75px; object-fit: cover; border: 3px solid #3b82f6; margin: 10px 0;" alt="User Face" />

            <ul style="background: white; padding: 15px 30px; border-radius: 5px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); text-align: left; list-style-type: none;">
              <li><b>Name:</b> ${name}</li>
              <li><b>Mobile:</b> ${mobile}</li>
              <li><b>Email:</b> ${email}</li>
              <li><b>Purpose:</b> ${purpose}</li>
            </ul>
            <br/>
            <div style="text-align: center;">
              <a href="${process.env.BACKEND_URL || 'http://localhost:5000'}/api/users/${newUser._id}/email-action?action=approve" style="padding: 12px 24px; background-color: #22c55e; color: white; text-decoration: none; border-radius: 5px; font-weight: bold; margin-right: 10px;">✅ APPROVE</a>
              <a href="${process.env.BACKEND_URL || 'http://localhost:5000'}/api/users/${newUser._id}/email-action?action=reject" style="padding: 12px 24px; background-color: #ef4444; color: white; text-decoration: none; border-radius: 5px; font-weight: bold;">❌ REJECT</a>
            </div>
            <p style="margin-top: 30px; font-size: 12px; color: #64748b;">(Note: Approving via email grants permanent 24/7 access. To set strict time schedules, please log in to the Admin Dashboard instead.)</p>
          </div>
        `,
        attachments: [
          {
            filename: 'profile.jpg',
            content: profile_image,
            encoding: 'base64',
            cid: 'user_profile' // references the img src in the HTML
          }
        ]
      }).catch(err => console.error("Admin Email failed:", err));
    }

    res.json({ message: "Registration submitted successfully" });
  } catch (error) {
    res.status(500).json({ detail: "Registration failed: " + error.message });
  }
});

// Protected: Admin List
router.get('/list', authMiddleware, async (req, res) => {
  try {
    const users = await User.find({}).sort('-createdAt');
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Protected: Admin Approve
router.put('/:id/approve', authMiddleware, async (req, res) => {
  try {
    const { name, expires_in_minutes, allowed_start_time, allowed_end_time } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });

    user.admin_approved = true;
    user.registration_status = 'approved';
    if (name) user.name = name;
    
    if (expires_in_minutes > 0) {
      user.access_expires_at = new Date(Date.now() + expires_in_minutes * 60000);
    } else {
      user.access_expires_at = null; // Never expire
    }

    if (allowed_start_time) user.allowed_start_time = allowed_start_time;
    if (allowed_end_time) user.allowed_end_time = allowed_end_time;

    await user.save();
    
    // Emit real-time update
    req.app.get('io').emit('user_updated', user);

    res.json({ message: "User approved successfully" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Protected: Admin Delete
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    await User.findByIdAndDelete(req.params.id);
    req.app.get('io').emit('user_deleted', req.params.id);
    res.json({ message: "User deleted" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Public: Email Action (Approve/Reject)
router.get('/:id/email-action', async (req, res) => {
  try {
    const { action } = req.query;
    const user = await User.findById(req.params.id);
    if (!user) return res.send('<h1 style="color: red; font-family: sans-serif; text-align: center; margin-top: 50px;">⚠️ Error: User not found or already deleted.</h1>');

    if (action === 'approve') {
      user.admin_approved = true;
      user.registration_status = 'approved';
      user.access_expires_at = null; // Permanent by default from email
      await user.save();
      req.app.get('io').emit('user_updated', user);
      res.send('<div style="font-family: sans-serif; text-align: center; margin-top: 100px;"><h1 style="color: #22c55e;">✅ User Approved Successfully!</h1><p style="color: #475569;">They now have permanent access to the smart lock.</p></div>');
    } else if (action === 'reject') {
      await User.findByIdAndDelete(req.params.id);
      req.app.get('io').emit('user_deleted', req.params.id);
      res.send('<div style="font-family: sans-serif; text-align: center; margin-top: 100px;"><h1 style="color: #ef4444;">❌ User Rejected & Deleted.</h1><p style="color: #475569;">The biometric data has been permanently destroyed.</p></div>');
    } else {
      res.send('<h1>Invalid Action</h1>');
    }
  } catch (error) {
    res.status(500).send('<h1>Server Error</h1>');
  }
});

module.exports = router;


