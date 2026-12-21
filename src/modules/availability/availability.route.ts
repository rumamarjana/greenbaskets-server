import express, { type Request, type Response } from 'express';

export  const availablityRouter = express.Router();

availablityRouter.get('/', (req: Request, res: Response) => {
  res.send('AvilablityRouter is running ');
});

