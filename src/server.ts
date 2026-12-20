import express, { Request, Response } from 'express';
import cors from "cors"
import http from 'http';
import path from "path";
import { fileURLToPath } from "url";
import saveData from './save-data.js';

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT) || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, '..', 'public');

// Serve static assets from public/
app.use(cors({
    methods: ["POST", "GET", "PUT"],
    origin: "*"
}))
app.use(express.json({ limit: "10mb" }))
app.use(express.urlencoded({ extended: true, limit: '10mb' }))
app.use(express.static(publicDir));
app.post("/save-data", async (req: Request, res: Response) => {
    try {
        const data = req?.body || null
        if (!data) throw new Error("Leads data missing")

        await saveData(data)
        res.status(201).json({
            success: true,
            message: "Leads data saved successfully"
        })
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Internal server error"
        res.status(500).json({
            success: false,
            message
        })
    }
})
// Explicitly serve public/index.html on /
app.get('/', (_req: Request, res: Response) => {
    res.sendFile(path.join(publicDir, 'index.html'));
});

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});

export default app