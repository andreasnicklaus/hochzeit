import { Router } from 'express';
import pool from '../db/pool.js';
import { sendRsvpNotification } from '../mail/send.js';
import { basicAuth } from '../middleware/auth.js';

const router = Router();

router.post('/', async (req, res) => {
  try {
    const { name, attending, food_preference, additional_guests, message } = req.body;

    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ error: 'Name ist erforderlich.' });
    }
    if (typeof attending !== 'boolean') {
      return res.status(400).json({ error: 'Teilnahme ist erforderlich.' });
    }

    const guests = Array.isArray(additional_guests) ? additional_guests : [];

    const result = await pool.query(
      `INSERT INTO rsvps (name, attending, food_preference, additional_guests, message)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING id, created_at`,
      [name.trim(), attending, (food_preference || '').trim(), JSON.stringify(guests), (message || '').trim()]
    );

    const rsvp = result.rows[0];

    // Fire-and-forget email notification
    sendRsvpNotification({ ...req.body, name: name.trim() });

    res.status(201).json({ success: true, id: rsvp.id });
  } catch (err) {
    console.error('RSVP error:', err);
    res.status(500).json({ error: 'Fehler beim Speichern. Bitte versuche es erneut.' });
  }
});

router.get('/', basicAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM rsvps ORDER BY created_at DESC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Fetch RSVPs error:', err);
    res.status(500).json({ error: 'Fehler beim Abrufen der RSVPs.' });
  }
});

router.delete('/:id', basicAuth, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM rsvps WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete RSVP error:', err);
    res.status(500).json({ error: 'Fehler beim Löschen.' });
  }
});

router.patch('/:id', basicAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { ignored, name, attending, food_preference, additional_guests, message } = req.body;

    // Soft delete / restore: only the `ignored` flag is sent
    if (name === undefined && attending === undefined) {
      if (typeof ignored !== 'boolean') {
        return res.status(400).json({ error: 'ignored muss ein Boolean sein.' });
      }
      await pool.query('UPDATE rsvps SET ignored = $1 WHERE id = $2', [ignored, id]);
      return res.json({ success: true });
    }

    // Full edit — same validation as create, `created_at` stays untouched
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ error: 'Name ist erforderlich.' });
    }
    if (typeof attending !== 'boolean') {
      return res.status(400).json({ error: 'Teilnahme ist erforderlich.' });
    }

    const guests = (Array.isArray(additional_guests) ? additional_guests : [])
      .filter(g => g && typeof g.name === 'string' && g.name.trim())
      .map(g => ({ name: g.name.trim(), food_preference: String(g.food_preference || '').trim() }));

    await pool.query(
      `UPDATE rsvps
       SET name = $1, attending = $2, food_preference = $3, additional_guests = $4::jsonb, message = $5
       WHERE id = $6`,
      [name.trim(), attending, (food_preference || '').trim(), JSON.stringify(guests), (message || '').trim(), id]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('Update RSVP error:', err);
    res.status(500).json({ error: 'Fehler beim Aktualisieren.' });
  }
});

export default router;
