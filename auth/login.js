import { Router } from "express";
import supabase from "../config/supabase.js";

const login = Router();

login.post('/', async (req, res) => {
  const { mail, password } = req.body;

  if (!mail || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: mail,
    password,
  });

  if (error) {
    return res.status(401).json({ error: error.message });
  }

  return res.status(200).json({
    message: 'Login successful.',
    user: data.user,
    session: data.session,
  });
});

export default login;
