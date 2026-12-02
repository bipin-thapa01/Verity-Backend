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
    }
  });

  if (error) {
    return res.status(400).json({ error: error.message });
  }

  return res.status(201).json({
    message: 'Signup Successful.',
    user: data.user,
  })
});

export default signup;