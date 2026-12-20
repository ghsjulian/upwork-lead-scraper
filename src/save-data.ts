import fs from 'fs/promises';
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, '..', 'public');
const dataFilePath = path.join(publicDir, 'data.json');

async function saveData<T>(data: T): Promise<void> {
    await fs.mkdir(publicDir, { recursive: true });

    const serialized = JSON.stringify(data, null, 2) + '\n';
    const tempFilePath = path.join(
        publicDir,
        `.data.json.${process.pid}.${Date.now()}.tmp`
    );

    await fs.writeFile(tempFilePath, serialized, 'utf8');
    await fs.rename(tempFilePath, dataFilePath);
}



export default saveData