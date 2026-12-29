import { GoogleGenAI } from "@google/genai";
import { Router } from "express";
import { env } from "../../config/env.ts"

export const chatRoute = Router();

// const env = env.GEMINI_API_KEY

const ai = new GoogleGenAI({apiKey:env.GEMINI_API_KEY});


chatRoute.get('/general',async(req,res) => {

  const interaction =await ai.interactions.create({
      model: env.GEMINI_AI_MODEL,
      input:"Hello! Tell me about healthy grocery shopping."
  })

console.log(interaction.output_text);

     res.send({
        message:interaction.output_text
     })
})



