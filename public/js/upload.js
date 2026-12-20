import loadData from "./index.js";

document.addEventListener("click", (e) => {
  const uploadModal = document.querySelector("#uploadModal");
  const btn = e.target.closest(".upload-btn");
  if (!btn) return;
  e.preventDefault();
  uploadModal?.classList.toggle("open");
});

document.addEventListener("click", (e) => {
  const uploadModal = document.querySelector("#uploadModal");
  const close = e.target.closest(".modal-close");
  if (!close) return;
  e.preventDefault();
  uploadModal?.classList.remove("open");
});

document.addEventListener("click", (e) => {
  const filename = document.getElementById("file-name");
  const fileUploadBtn = document.getElementById("file-upload-btn");
  const input = e.target.closest("#data-file");
  if (!input) return;
  input.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    filename.textContent = "Selected : " + file.name;
  });

  fileUploadBtn.addEventListener("click", async () => {
    const file = input.files[0];
    if (!file) return;

    try {
      fileUploadBtn.disabled = true;
      fileUploadBtn.textContent = "Please wait...";
      const rawText = await file.text();
      const parsedData = JSON.parse(rawText);

      //const api = "http://localhost:3000/save-data";
      const api = "https://upwork-lead-scraper.onrender.com/save-data";
      fileUploadBtn.textContent = "Processing...";
      const response = await fetch(api, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(parsedData),
      });

      if (!response.ok) {
        throw new Error(`Upload failed with status ${response.status}`);
      }

      const result = await response.json();
      fileUploadBtn.textContent = "Upload Data";
      fileUploadBtn.disabled = false;
      input.value = "";
      loadData();
      uploadModal?.classList.remove("open");
    } catch (err) {
      fileUploadBtn.disabled = false;
      fileUploadBtn.textContent = "Upload Data";
      console.error("Invalid JSON or upload error:", err);
    }
  });
});
