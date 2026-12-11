const express = require('express');
const { pool } = require('../db/database');

const router = express.Router();

// GET /api/courses
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.code, c.title, c.lecturer_id, u.full_name AS lecturer_name, c.created_at
       FROM courses c
       LEFT JOIN users u ON c.lecturer_id = u.id
       ORDER BY c.code ASC`
    );
    return res.json(rows);
  } catch (err) {
    console.error('Get courses error:', err);
    return res.status(500).json({ error: 'Failed to fetch courses' });
  }
});

// POST /api/courses (admin / qa / lecturer)
router.post('/', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!['admin', 'qa', 'lecturer'].includes(req.session.role)) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }

  try {
    const { code, title, lecturer_id } = req.body;
    if (!code || !title) {
      return res.status(400).json({ error: 'code and title are required' });
    }

    const [result] = await pool.query(
      'INSERT INTO courses (code, title, lecturer_id) VALUES (?, ?, ?)',
      [code.trim().toUpperCase(), title.trim(), lecturer_id || req.session.userId]
    );

    return res.status(201).json({
      id: result.insertId,
      code: code.trim().toUpperCase(),
      title: title.trim()
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Course code already exists' });
    }
    console.error('Create course error:', err);
    return res.status(500).json({ error: 'Failed to create course' });
  }
});

module.exports = router;
