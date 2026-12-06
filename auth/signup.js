import { Router } from "express";
import supabase from "../config/supabase.js";

const signup = Router();

signup.post('/', async (req, res) => {
  const { name, mail, password } = req.body;

  if (!name || !mail || !password) {
    return res.status(400).json({ error: "All fields are required!" });
  }

  const { data, error } = await supabase.auth.signUp({
    email: mail,
    password,
    options: {
      data: { name },
      emailRedirectTo: process.env.FRONTEND_URL || 'http://localhost:3000',
    }
  });

  if (error) {
    return res.status(400).json({ error: error.message });
  }

  if (data.user?.identities?.length === 0) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  return res.status(201).json({
    message: 'Signup Successful.',
    user: data.user,
    session: data.session,
  })
});

export default signup;
