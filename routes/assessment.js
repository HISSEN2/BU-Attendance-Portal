const express = require('express');
const { pool } = require('../db/database');

const router = express.Router();

// GET /api/assessment
router.get('/', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const isStaff = ['lecturer', 'admin', 'qa'].includes(req.session.role);
    const sql = isStaff
      ? `SELECT a.id, a.course_id, c.code AS course_code, a.user_id,
                u.full_name, u.reg_number, a.title, a.score, a.max_score, a.remarks, a.created_at
         FROM assessments a
         JOIN courses c ON a.course_id = c.id
         JOIN users u ON a.user_id = u.id
         ORDER BY a.created_at DESC`
      : `SELECT a.id, a.course_id, c.code AS course_code, a.title, a.score, a.max_score, a.remarks, a.created_at
         FROM assessments a
         JOIN courses c ON a.course_id = c.id
         WHERE a.user_id = ?
         ORDER BY a.created_at DESC`;

    const [rows] = isStaff
      ? await pool.query(sql)
      : await pool.query(sql, [req.session.userId]);

    return res.json(rows);
  } catch (err) {
    console.error('Get assessments error:', err);
    return res.status(500).json({ error: 'Failed to fetch assessments' });
  }
});

// POST /api/assessment (lecturer / admin / qa)
router.post('/', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!['lecturer', 'admin', 'qa'].includes(req.session.role)) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }

  try {
    const { course_id, user_id, title, score, max_score = 100, remarks = '' } = req.body;
    if (!course_id || !user_id || !title || score === undefined) {
      return res.status(400).json({ error: 'course_id, user_id, title, and score are required' });
    }

    const [result] = await pool.query(
      `INSERT INTO assessments (course_id, user_id, title, score, max_score, remarks)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [course_id, user_id, title.trim(), Number(score), Number(max_score) || 100, remarks]
    );

    return res.status(201).json({
      id: result.insertId,
      course_id,
      user_id,
      title: title.trim(),
      score: Number(score),
      max_score: Number(max_score) || 100
    });
  } catch (err) {
    console.error('Create assessment error:', err);
    return res.status(500).json({ error: 'Failed to save assessment' });
  }
});

module.exports = router;
