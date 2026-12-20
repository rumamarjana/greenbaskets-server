// import app from "./app.ts";
// import { connectToMongoDB } from "./config/db.ts";


// app.listen(5000, () =>{
//     connectToMongoDB()
// });
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

app.get('/', (req: Request, res: Response) => {
  res.send('Hello World!');
});

app.listen(5000);