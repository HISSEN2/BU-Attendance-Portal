const express = require('express');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../db/database');

const router = express.Router();

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// POST /api/attendance/session (lecturer / admin / qa)
router.post('/session', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!['lecturer', 'admin', 'qa'].includes(req.session.role)) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }

  try {
    const { course_id, duration_minutes = 30, latitude, longitude, radius_meters = 100 } = req.body;
    if (!course_id) {
      return res.status(400).json({ error: 'course_id is required' });
    }

    const qrToken = uuidv4();
    const expiresAt = new Date(Date.now() + Number(duration_minutes) * 60 * 1000);

    const [result] = await pool.query(
      `INSERT INTO attendance_sessions
        (course_id, qr_token, latitude, longitude, radius_meters, expires_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        course_id,
        qrToken,
        latitude ?? null,
        longitude ?? null,
        Number(radius_meters) || 100,
        expiresAt,
        req.session.userId
      ]
    );

    const qrDataUrl = await QRCode.toDataURL(qrToken);

    return res.status(201).json({
      id: result.insertId,
      course_id,
      qr_token: qrToken,
      qr_data_url: qrDataUrl,
      expires_at: expiresAt
    });
  } catch (err) {
    console.error('Create session error:', err);
    return res.status(500).json({ error: 'Failed to create attendance session' });
  }
});

// POST /api/attendance/check-in (student scans QR)
router.post('/check-in', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const { qr_token, latitude, longitude, device_verified = false } = req.body;
    if (!qr_token) {
      return res.status(400).json({ error: 'qr_token is required' });
    }

    const [sessions] = await pool.query(
      'SELECT * FROM attendance_sessions WHERE qr_token = ?',
      [qr_token]
    );
    if (sessions.length === 0) {
      return res.status(404).json({ error: 'Invalid QR session token' });
    }

    const sessionRow = sessions[0];
    if (new Date(sessionRow.expires_at) < new Date()) {
      return res.status(410).json({ error: 'Attendance session has expired' });
    }

    if (sessionRow.latitude != null && sessionRow.longitude != null && latitude != null && longitude != null) {
      const distance = haversineMeters(
        Number(sessionRow.latitude),
        Number(sessionRow.longitude),
        Number(latitude),
        Number(longitude)
      );
      if (distance > Number(sessionRow.radius_meters)) {
        return res.status(400).json({
          error: `Outside allowed check-in radius (${Math.round(distance)}m away; max ${sessionRow.radius_meters}m)`
        });
      }
    }

    const [insertRes] = await pool.query(
      `INSERT INTO attendance_records (session_id, user_id, device_verified, latitude, longitude)
       VALUES (?, ?, ?, ?, ?)`,
      [
        sessionRow.id,
        req.session.userId,
        device_verified ? 1 : 0,
        latitude ?? null,
        longitude ?? null
      ]
    );

    return res.status(201).json({
      id: insertRes.insertId,
      session_id: sessionRow.id,
      status: 'present'
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Attendance already recorded for this session' });
    }
    console.error('Check-in error:', err);
    return res.status(500).json({ error: 'Failed to record attendance' });
  }
});

// GET /api/attendance/records
router.get('/records', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const isStaff = ['lecturer', 'admin', 'qa'].includes(req.session.role);
    const sql = isStaff
      ? `SELECT r.id, r.session_id, r.user_id, u.full_name, u.reg_number,
                c.code AS course_code, c.title AS course_title,
                r.device_verified, r.marked_at
         FROM attendance_records r
         JOIN users u ON r.user_id = u.id
         JOIN attendance_sessions s ON r.session_id = s.id
         JOIN courses c ON s.course_id = c.id
         ORDER BY r.marked_at DESC`
      : `SELECT r.id, r.session_id, r.user_id,
                c.code AS course_code, c.title AS course_title,
                r.device_verified, r.marked_at
         FROM attendance_records r
         JOIN attendance_sessions s ON r.session_id = s.id
         JOIN courses c ON s.course_id = c.id
         WHERE r.user_id = ?
         ORDER BY r.marked_at DESC`;

    const [rows] = isStaff
      ? await pool.query(sql)
      : await pool.query(sql, [req.session.userId]);

    return res.json(rows);
  } catch (err) {
    console.error('Fetch records error:', err);
    return res.status(500).json({ error: 'Failed to load attendance records' });
  }
});

module.exports = router;
