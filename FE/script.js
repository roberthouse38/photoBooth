// VIDEO  → preview
// CANVAS → hasil
// PHOTOS → data
// GRID   → UI
// DOWNLOAD → canvas final

//Setup, id diambil dari laman html
const video = document.getElementById("video");             //live cam         
const captureBtn = document.getElementById("captureBtn");   //tombol capture
const canvas = document.getElementById("canvas");           //hasil capture
const photo = document.getElementById("photo");             //
const ctx = canvas.getContext("2d");                        //kuas
const photoGrid = document.getElementById("photoGrid");     //preview grid
const downloadBtn = document.getElementById("downloadBtn"); //tombol download canvas
const photos = [];                                          //array hasil foto (album mentah)
const frame = document.getElementById("frame");             //frame custom
const cameraStatus = document.getElementById("cameraStatus");
const faceCanvas = document.getElementById("faceCanvas");   //overlay kotak AI (digambar ai.js)

// //State or variabel kontrol  (METODE LAMA)        
// let currentFilter = "none";         // filter aktif diawal? (tidak) 
// let currentFrame = null;            // overlay png 
// let layoutMode = "grid";            // "grid" | "strip"
// let useFrameOnDownload = true;      // lol idk
// let retakeIndex = null;             // null = mode normal

// URL Google Apps Script untuk upload ke Google Drive (ganti di sini kalau pindah folder/script)
// URL lama (folder pertama): https://script.google.com/macros/s/AKfycbxOjsvVJKuc13qqFp8hZlUscyy_sQGj5JoJwnJyoXoW692P1lZhdcEVBRREosFJQZ9Z/exec
const DRIVE_UPLOAD_URL = "https://script.google.com/macros/s/AKfycbxAC00PwBPlLGAykt7-w4FtJkiJcpbICa30czCResdGZyjEGMyJpyxZS0CZnGcweVYs8w/exec";

// ===== KUALITAS HASIL =====
// Kertas hasil digambar OUTPUT_SCALE kali lebih besar dari ukuran di LAYOUTS
// (strip 360x1120 -> 1080x3360, grid 700x600 -> 2100x1800). Tampilan sama, hanya lebih tajam.
const OUTPUT_SCALE = 3;
// Foto mentah disimpan maksimal selebar ini (cukup untuk kertas 3x, hemat memori untuk kamera 4K)
const MAX_PHOTO_WIDTH = 1920;
// Kualitas JPEG hasil akhir (0-1). 0.92 = hampir tidak bisa dibedakan dari aslinya
const JPEG_QUALITY = 0.92;

// State (METODE BARU)
const STATE = {
    layout: "grid",
    filter: "none",
    frame: null,
    retakeIndex: null,
    maxPhotos: 4,
    aiBoxOnDownload: true,   //true = kotak AI ikut di hasil download/gallery, false = hasil bersih

    effects: {
        grain: false,
        lightLeak: false,
        vignette: false,
        duotone: false
    }
};
// Layout object
const LAYOUTS = {
    grid: {
        canvasWidth: 700,
        canvasHeight: 600,
        cols: 2,
        rows: 2,
        frames: ["../frame/frame1.png"]
    },
    strip: {
        canvasWidth: 360,
        canvasHeight: 1120,
        cols: 1,
        rows: 4,
        frames: ["../frame/frame2.png"]
    }
};
// Filters object
const FILTERS = {
  normal: "none",
  grayscale: "grayscale(1)",
  sepia: "sepia(1)",
  vintage: "contrast(1.1) brightness(1.05) sepia(0.6)",
  neon: "contrast(1.6) saturate(2) hue-rotate(90deg)",
  purple: "hue-rotate(260deg) saturate(1.5)",
  goldenHour: "sepia(0.4) contrast(1.2) brightness(1.1) hue-rotate(-10deg)",
  DisposableCamera: "contrast(1.3) saturate(1.4) brightness(1.05)"
};

// ===== AKSES KAMERA (real-time) + PILIH KAMERA =====
const cameraSelect = document.getElementById("cameraSelect");
const cameraSelectWrap = document.getElementById("cameraSelectWrap");
const CAMERA_STORAGE_KEY = "photobooth.cameraId";   //kamera terakhir diingat di localStorage
let currentStream = null;

async function startCamera(deviceId) {
    captureBtn.disabled = true;
    cameraStatus.textContent = "Starting camera...";

    //matikan kamera lama dulu (banyak HP tidak bisa menyalakan 2 kamera sekaligus)
    if (currentStream) {
        currentStream.getTracks().forEach(track => track.stop());
        currentStream = null;
    }

    //minta resolusi setinggi mungkin (4K); "ideal" = kalau tidak bisa, browser memberi yang terbaik
    //yang didukung kamera (webcam laptop biasanya 720p, webcam USB 1080p)
    const constraints = {
        width: { ideal: 3840 },
        height: { ideal: 2160 }
    };
    if (deviceId) constraints.deviceId = { exact: deviceId };

    try {
        currentStream = await navigator.mediaDevices.getUserMedia({ video: constraints });
    } catch (err) {
        //kamera yang diingat sudah tidak ada (misal webcam USB dicabut) -> pakai kamera default
        if (deviceId && (err.name === "OverconstrainedError" || err.name === "NotFoundError")) {
            localStorage.removeItem(CAMERA_STORAGE_KEY);
            return startCamera();
        }
        cameraStatus.textContent = "Camera access denied. Check your browser permissions.";
        console.error(err);
        return;
    }

    video.srcObject = currentStream;
    const track = currentStream.getVideoTracks()[0];
    const settings = track.getSettings();

    //cermin (mirror) hanya di tampilan live untuk kamera depan / webcam.
    //Kamera belakang HP ("environment") tidak dicermin. Hasil foto tetap normal (tidak terbalik).
    video.classList.toggle("mirrored", settings.facingMode !== "environment");

    //tampilkan resolusi yang benar-benar didapat dari kamera
    cameraStatus.textContent = `Camera ready (${settings.width}×${settings.height}).`;
    captureBtn.disabled = false;

    if (settings.deviceId) localStorage.setItem(CAMERA_STORAGE_KEY, settings.deviceId);
    await fillCameraList(settings.deviceId);
}

//isi dropdown dengan semua kamera. Nama kamera baru tersedia SETELAH izin kamera diberikan.
async function fillCameraList(activeId) {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter(d => d.kind === "videoinput");

    //cuma 1 kamera -> dropdown tetap tampil (menjaga tata letak sejajar) tapi tidak bisa dipilih
    cameraSelect.disabled = cameras.length < 2;
    cameraSelectWrap.classList.toggle("is-single", cameras.length < 2);

    cameraSelect.innerHTML = "";
    cameras.forEach((cam, i) => {
        const option = document.createElement("option");
        option.value = cam.deviceId;
        option.textContent = cam.label || `Kamera ${i + 1}`;
        option.selected = cam.deviceId === activeId;
        cameraSelect.appendChild(option);
    });
}

cameraSelect.addEventListener("change", () => startCamera(cameraSelect.value));

if (!navigator.mediaDevices?.getUserMedia) {
    cameraStatus.textContent = "This browser does not support camera access.";
} else {
    startCamera(localStorage.getItem(CAMERA_STORAGE_KEY) || undefined);
}

// Tombol Ambil Foto (hasilnya berubah sesuai filter)
captureBtn.addEventListener("click", () => {

    // kalau sudah 4 dan bukan retake -> stop
    if (!video.videoWidth || !video.videoHeight) {
        cameraStatus.textContent = "Wait for the camera preview to load.";
        return;
    }

    if (photos.length >= STATE.maxPhotos && STATE.retakeIndex === null){
        return;
    }

    //ukuran foto 
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    //filter kamera
    ctx.filter = FILTERS[STATE.filter] || "none";


    //snapshot 1 frame kamera ke canvas
    ctx.drawImage(video, 0, 0);
    ctx.filter = "none";

    savePhoto();
    updatePreviewLayout();

    //disabling mode retake
    if (photos.length >= STATE.maxPhotos && STATE.retakeIndex === null){
        captureBtn.disabled = true;
        captureBtn.classList.add("opacity-50");
    }
});

// Posisi kotak foto di kertas (dalam ukuran LAYOUTS, belum dikali OUTPUT_SCALE).
// Dipakai BERSAMA oleh preview dan download, jadi susunan keduanya selalu sama.
function getCellLayout(layout) {
    const margin = 20;
    const footerH = 60;
    const W = layout.canvasWidth;
    const H = layout.canvasHeight;

    const photoW = (W - (layout.cols + 1) * margin) / layout.cols;
    const photoH = (H - (layout.rows + 1) * margin - footerH) / layout.rows;

    const cells = [];
    for (let i = 0; i < layout.cols * layout.rows; i++) {
        const col = i % layout.cols;
        const row = Math.floor(i / layout.cols);
        cells.push({
            x: margin + col * (photoW + margin),
            y: margin + row * (photoH + margin),
            w: photoW,
            h: photoH
        });
    }
    return { W, H, cells };
}

//Preview
function updatePreviewLayout() {
    const layout = LAYOUTS[STATE.layout];
    const previewBox = document.querySelector(".preview-box");
    const grid = document.getElementById("photoGrid");

    //grid class change system anjay
    grid.className = "photo-grid " + STATE.layout;

    // set aspect ratio preview sesuai canvas
    previewBox.style.aspectRatio =
        layout.canvasWidth + " / " + layout.canvasHeight;

    // posisikan tiap foto preview persis seperti di hasil download (dalam persen)
    const { W, H, cells } = getCellLayout(layout);
    Array.from(grid.children).forEach((img, i) => {
        const cell = cells[i];
        if (!cell) return;
        img.style.left   = (cell.x / W * 100) + "%";
        img.style.top    = (cell.y / H * 100) + "%";
        img.style.width  = (cell.w / W * 100) + "%";
        img.style.height = (cell.h / H * 100) + "%";
    });
}

// objek
const layoutConfig = {
    grid: {
        defaultFrame: "../frame/frame1.png"
    },
    strip: {
        defaultFrame: "../frame/frame2.png"
    }
};

// Fungsi pasang frame
function updateLayoutButtons() {
    const frameButtons = document.querySelectorAll(".frame-btn");

    frameButtons.forEach(btn => {
        //tombol frame hanya aktif kalau cocok dengan layout ("No Frame" selalu boleh)
        btn.disabled = btn.dataset.frame !== "" && btn.dataset.layout !== STATE.layout;
        //frame yang sedang dipakai diberi highlight
        btn.classList.toggle("active", btn.dataset.frame === (STATE.frame || ""));
    });
}

document.querySelectorAll(".frame-btn").forEach(btn => {
    btn.addEventListener("click", () => {

        const framePath = btn.dataset.frame;

        //pindahkan highlight ke frame yang diklik
        document.querySelectorAll(".frame-btn").forEach(b => b.classList.toggle("active", b === btn));

        if (!framePath) {
            STATE.frame = null;
            framePreview.src = "";
            return;
        }

        STATE.frame = framePath;
        framePreview.src = framePath;
    });
});

document.querySelectorAll(".effect-btn").forEach(btn => {
    btn.addEventListener("click", () => {

        const effectName = btn.dataset.effect;

        // toggle true/false
        STATE.effects[effectName] = !STATE.effects[effectName];

        // highlight tombol aktif
        btn.classList.toggle("active", STATE.effects[effectName]);
    });
});


// Fungsi layout dan frame saling terhubung
function highlightActiveLayout() {
    const layoutButtons = document.querySelectorAll(".layout-btn");

    layoutButtons.forEach(btn => {
        btn.classList.toggle("active", btn.dataset.layout === STATE.layout);
    });
}

function setLayout(mode) {
    STATE.layout = mode;

    // reset frame
    STATE.frame = null;
    framePreview.src = "";
    
    updatePreviewLayout();  
    updateLayoutButtons();
    highlightActiveLayout();
}

// ===== EFEK =====
// Semua efek bekerja pada AREA (x, y, w, h) di sebuah context "c".
// Saat ini efek hanya dipakai saat download, ke SELURUH kertas (margin strip ikut kena),
// lihat drawFinal().

// block = ukuran butiran dalam piksel. Kertas 3x lebih besar -> block 3,
// supaya butiran grain tetap terlihat kasar seperti versi lama (tidak jadi terlalu halus)
function applyFilmGrain(c, x, y, w, h, intensity = 30, block = 1) {
    const imageData = c.getImageData(x, y, w, h);
    const data = imageData.data;
    const blocksPerRow = Math.ceil(w / block);
    const noiseRow = new Float32Array(blocksPerRow);

    for (let py = 0; py < h; py++) {
        //acak noise baru setiap 'block' baris
        if (py % block === 0) {
            for (let b = 0; b < blocksPerRow; b++) {
                noiseRow[b] = (Math.random() - 0.5) * intensity;
            }
        }
        for (let px = 0; px < w; px++) {
            const noise = noiseRow[(px / block) | 0];
            const i = (py * w + px) * 4;

            data[i] += noise;     // R
            data[i + 1] += noise; // G
            data[i + 2] += noise; // B
        }
    }

    c.putImageData(imageData, x, y);
}
function applyLightLeak(c, x, y, w, h) {
    const gradient = c.createLinearGradient(x, y, x + w, y + h);

    gradient.addColorStop(0, "rgba(255, 0, 120, 0.25)");
    gradient.addColorStop(0.5, "rgba(255, 200, 0, 0.15)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");

    c.fillStyle = gradient;
    c.fillRect(x, y, w, h);
}
function applyDuotone(c, x, y, w, h, color1, color2) {
    const imageData = c.getImageData(x, y, w, h);
    const data = imageData.data;

    for (let i = 0; i < data.length; i += 4) {
        const avg = (data[i] + data[i+1] + data[i+2]) / 3;

        data[i]     = (avg / 255) * color1.r + (1 - avg/255) * color2.r;
        data[i + 1] = (avg / 255) * color1.g + (1 - avg/255) * color2.g;
        data[i + 2] = (avg / 255) * color1.b + (1 - avg/255) * color2.b;
    }

    c.putImageData(imageData, x, y);
}
function applyVignette(c, x, y, w, h) {
    const gradient = c.createRadialGradient(
        x + w/2, y + h/2, w/4,
        x + w/2, y + h/2, w/1.2
    );

    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,0.5)");

    c.fillStyle = gradient;
    c.fillRect(x, y, w, h);
}

// Terapkan semua efek yang aktif ke satu area foto (urutan sama seperti versi lama)
function applyEffects(c, x, y, w, h) {
    x = Math.round(x); y = Math.round(y);
    w = Math.round(w); h = Math.round(h);

    if (STATE.effects.duotone)   applyDuotone(c, x, y, w, h, {r:255,g:0,b:120}, {r:0,g:0,b:80});
    if (STATE.effects.grain)     applyFilmGrain(c, x, y, w, h, 25, OUTPUT_SCALE);
    if (STATE.effects.lightLeak) applyLightLeak(c, x, y, w, h);
    if (STATE.effects.vignette)  applyVignette(c, x, y, w, h);
}

// ===== PREVIEW =====
// Preview digambar di canvas KECIL (lebar 320px) supaya ringan. Efek TIDAK ditampilkan di preview.
const PREVIEW_WIDTH = 320;

function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
}

// sumber foto: versi dengan kotak AI atau versi bersih
function getPhotoSource(p, forDownload) {
    if (forDownload && !STATE.aiBoxOnDownload) return p.raw;
    return p.boxed || p.raw;
}

function renderPreview(index) {
    const p = photos[index];
    const src = getPhotoSource(p, false);
    const w = PREVIEW_WIDTH;
    const h = Math.round(src.height * w / src.width);

    const c = makeCanvas(w, h);
    const cx = c.getContext("2d");
    cx.drawImage(src, 0, 0, w, h);

    photoGrid.children[index].src = c.toDataURL("image/jpeg", 0.85);
}

// Gambar foto ke kotak (x, y, w, h) dengan "crop tengah" (seperti CSS object-fit: cover):
// proporsi foto tetap asli (tidak gepeng), pinggiran yang berlebih dipotong rata kiri-kanan / atas-bawah
function drawImageCover(c, img, x, y, w, h) {
    const scale = Math.max(w / img.width, h / img.height);
    const cropW = w / scale;
    const cropH = h / scale;
    const cropX = (img.width - cropW) / 2;
    const cropY = (img.height - cropH) / 2;

    c.drawImage(img, cropX, cropY, cropW, cropH, x, y, w, h);
}


// Gambar kotak AI + label ekspresi ke foto (gaya sama dengan drawBoundingBox di ai.js).
// face.box dalam angka 0-1 (relatif ke ukuran video), jadi bisa dipakai di ukuran foto berapa pun.
function drawFaceBox(c, face, w, h) {
    const k = w / (faceCanvas.width || w);   //skala garis & font, mengikuti ukuran video asli
    const x = face.box.x * w;
    const y = face.box.y * h;

    c.strokeStyle = "#00ff88";
    c.lineWidth = 3 * k;
    c.strokeRect(x, y, face.box.width * w, face.box.height * h);

    c.font = `bold ${20 * k}px Arial`;
    const labelH = 30 * k;
    const padX = 10 * k;
    const labelY = Math.max(0, y - labelH);
    c.fillStyle = "#00ff88";
    c.fillRect(x, labelY, c.measureText(face.expression).width + padX * 2, labelH);
    c.fillStyle = "#000000";
    c.textBaseline = "middle";
    c.fillText(face.expression, x + padX, labelY + labelH / 2);
}

// fungsi simpan foto as a data
function savePhoto() {
    //foto dari kamera 4K diperkecil ke maksimal MAX_PHOTO_WIDTH supaya hemat memori
    const ratio = Math.min(1, MAX_PHOTO_WIDTH / canvas.width);
    const w = Math.round(canvas.width * ratio);
    const h = Math.round(canvas.height * ratio);

    //versi BERSIH (filter saja, tanpa kotak AI). Disimpan sebagai canvas, bukan dataURL,
    //supaya tidak perlu encode/decode PNG berulang-ulang (lebih ringan)
    const raw = makeCanvas(w, h);
    raw.getContext("2d").drawImage(canvas, 0, 0, w, h);

    //versi dengan KOTAK AI, hanya dibuat kalau AI sedang mendeteksi wajah (window.aiFace diisi ai.js).
    //Kotak digambar ulang di sini (bukan menyalin faceCanvas), karena tampilan live bisa dicermin
    //sedangkan foto tidak -> posisi kotak & tulisan label tetap benar di foto.
    let boxed = null;
    if (window.aiFace) {
        boxed = makeCanvas(w, h);
        const bx = boxed.getContext("2d");
        bx.drawImage(canvas, 0, 0, w, h);
        drawFaceBox(bx, window.aiFace, w, h);
    }

    //data foto (efek BELUM diterapkan, efek ditambahkan saat download)
    const photoData = {
        raw,
        boxed,
        w,
        h,
        time: new Date()
    };

    // kalau sedang masuk mode retake
    if (STATE.retakeIndex != null) {

        photos[STATE.retakeIndex] = photoData;
        //update gambar di grid
        renderPreview(STATE.retakeIndex);
        //hapus highlight
        photoGrid.children[STATE.retakeIndex].classList.remove("selected");
        //keluar dari mode retake
        STATE.retakeIndex = null;

        if (photos.length >= STATE.maxPhotos){
            captureBtn.disabled = true;
            captureBtn.classList.add("opacity-50")
        }

        return;
    }

    // mode normal
    photos.push(photoData);

    const img = document.createElement("img");
    img.dataset.index = photos.length - 1;

    photoGrid.appendChild(img);
    renderPreview(photos.length - 1);

    img.addEventListener("click", () => {
        document.querySelectorAll(".photo-grid img").forEach(i => i.classList.remove("selected"));

        img.classList.add("selected");

        STATE.retakeIndex = Array.from(photoGrid.children).indexOf(img);
        alert("Retake photo #" + (STATE.retakeIndex + 1));

        //saat sudah 4x take, captureBtn aktif
        captureBtn.disabled = false;
        captureBtn.classList.remove("opacity-50")
    });
}

// Filter foto (untuk pas preview video)
document.querySelectorAll("[data-filter]").forEach(btn => {
    btn.addEventListener("click", ()=> {
        STATE.filter = btn.dataset.filter;

        //highlight filter yang dipilih
        document.querySelectorAll("[data-filter]").forEach(b => b.classList.toggle("active", b === btn));

        video.classList.remove("filter-grayscale", "filter-sepia");   //hapus filter lama, class "mirrored" tetap
        if (STATE.filter === "grayscale") {
            video.classList.add("filter-grayscale"); //ini di css class            
        } else if (STATE.filter === "sepia") {
            video.classList.add("filter-sepia"); //ini juga
        }
    });
});

// Frame Foto
const framePreview = document.getElementById("framePreview");

// Logic Reset Button
const resetBtn = document.getElementById("resetBtn");

resetBtn.addEventListener("click", () => {
    
    photoGrid.innerHTML = "";
    photos.length = 0;
    STATE.retakeIndex = null;
    STATE.filter = "none";
    STATE.frame = null;
    Object.keys(STATE.effects).forEach(effectName => {
        STATE.effects[effectName] = false;
    });

    video.classList.remove("filter-grayscale", "filter-sepia");   //hapus filter lama, class "mirrored" tetap
    framePreview.src = "";
    document.querySelectorAll(".effect-btn").forEach(btn => {
        btn.classList.remove("active");
    });
    //highlight balik ke "Normal" dan "No Frame"
    document.querySelectorAll("[data-filter]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.filter === "none");
    });
    updateLayoutButtons();

    captureBtn.disabled = false;
    captureBtn.classList.remove("opacity-50");
});

//kunci tombol frame sesuai layout awal sejak halaman dibuka
updateLayoutButtons();
//atur bentuk preview box sejak awal (tanpa padding, tingginya dari aspect-ratio ini)
updatePreviewLayout();


// Logic Download Foto dari canvas
downloadBtn.onclick = () => {
    if (photos.length === 0) return;

    const layout = LAYOUTS[STATE.layout];
    const S = OUTPUT_SCALE;   //semua ukuran (margin, footer, font) dikali S

    canvas.width = layout.canvasWidth * S;
    canvas.height = layout.canvasHeight * S;

    ctx.fillStyle = "#fff";
    // ctx.fillStyle = "rgba(255, 0, 150, 0.2)";
    ctx.fillRect(0,0, canvas.width, canvas.height);

    //posisi kotak foto sama dengan preview (getCellLayout), lalu dikali S
    const { cells } = getCellLayout(layout);

    //foto disimpan sebagai canvas, jadi bisa langsung digambar (tidak perlu menunggu onload)
    photos.forEach((p, index) => {
        const cell = cells[index];
        if (!cell) return;

        //crop tengah: foto 16:9 dari webcam HD tidak jadi gepeng di kotak 4:3
        drawImageCover(ctx, getPhotoSource(p, true), cell.x * S, cell.y * S, cell.w * S, cell.h * S);
    });

    drawFinal();
};

/* ====================================================================
   KODE LAMA (DI-COMMENT / DI-TUTUP UNTUK IN CASE ROLLBACK)
   ====================================================================
function downloadFinal() {
    
    async function uploadPhoto() {
        canvas.toBlob(async(blob) => {
            
            //FormData di inisialisasi jadi variabel bernama "formData"
            const formData = new FormData();

            //FormData = menyiapkan wadah untuk membungkus data ke Binary Large Object
            formData.append(
                "photo",
                blob, 
                "photo.png"); // Memasukkan Blob dengan nama file "photo.png"

            formData.append(
                "filter",
                STATE.filter
            );

            formData.append(
                "layout",
                    STATE.layout
            );
                
            //Await = menunggu server respon 
            const response = await fetch(
                "http://localhost:3000/upload", 
                {
                    method: "POST",
                    body: formData     //mengirim objek FormData
                }    
            );

            // Await = Menunggu Konversi Respon Server Menjadi Format JSON
            const data = await response.json();
            console.log("Server Menjawab: ", data);
        }, "image/png");
    }

    uploadPhoto();

    const link = document.createElement("a");
    link.download = "photobooth.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
}
==================================================================== */

// KODE BARU (Mengirim ke SQLite lokal + Google Drive, Tanpa download otomatis ke lokal)
// Download file ke perangkat (laptop: folder Downloads, HP/tablet: folder Download / file manager)
function saveToDevice(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    //beri waktu browser memulai download sebelum URL sementara dihapus dari memori
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function downloadFinal() {
    // 1. Upload ke database lokal SQLite & folder uploads
    //JPEG kualitas tinggi (bukan PNG): PNG kertas 3x bisa 5-10 MB, JPEG 0.92 sekitar 1-2 MB
    canvas.toBlob(blob => {
        // 0. Simpan file ke perangkat (folder Download), pakai blob yang sama supaya tidak encode 2x
        saveToDevice(blob, `photobooth_${Date.now()}.jpg`);

        const formData = new FormData();
        formData.append("photo", blob, "photo.jpg");
        formData.append("filter", STATE.filter);
        formData.append("layout", STATE.layout);
        fetch("http://localhost:3000/upload", { method: "POST", body: formData }).catch(console.error);
    }, "image/jpeg", JPEG_QUALITY);

    // 2. Upload otomatis ke Google Drive di latar belakang (Background) & Tampilkan Popup Sukses
    try {
        // OPTIMASI 1: Gunakan JPEG (kualitas 0.8) bukan PNG. 
        // Ukuran berkas berkurang drastis dari ~600KB menjadi ~100KB (hemat 80%+), membuat upload 6x lebih cepat!
        // (update: kualitas dinaikkan ke JPEG_QUALITY = 0.92 karena kertas sekarang 3x lebih besar)
        const base64 = canvas.toDataURL("image/jpeg", JPEG_QUALITY).split(",")[1];
        
        console.log("Mengunggah foto ke Google Drive di latar belakang...");
        
        // OPTIMASI 2: Hilangkan await agar fetch berjalan asinkronus di background tanpa membekukan browser
        // Body berupa string -> dikirim sebagai text/plain, jadi browser bisa membaca
        // balasan Apps Script ({ok: true/false}) tanpa perlu mode "no-cors".
        fetch(DRIVE_UPLOAD_URL, {
            method: "POST",
            body: JSON.stringify({ filename: `photobooth_${Date.now()}.jpg`, mimeType: "image/jpeg", base64 })
        })
        .then(res => res.json())
        .then(result => {
            if (!result.ok) throw new Error(result.error || "Upload ditolak server");
            console.log("Upload Google Drive Selesai!", result.name);
            alert("Yay! Foto kenang-kenangan Anda berhasil di-upload ke Google Drive! 💖");
        })
        .catch(err => {
            console.error(err);
            alert("Gagal mengunggah foto ke Google Drive.");
        });
        
    } catch (err) {
        console.error(err);
    }
}


function drawFinal() {
    //efek ke SELURUH kertas (foto + margin strip), sebelum frame & teks footer
    applyEffects(ctx, 0, 0, canvas.width, canvas.height);

    if (STATE.frame){
        const frameImg = new Image();
        frameImg.src = STATE.frame;
        frameImg.onload = () => {
            ctx.drawImage(frameImg, 0, 0, canvas.width, canvas.height);
            drawFooter();
        };
    } else {
        drawFooter();
    }
}


function drawFooter() {
    const S = OUTPUT_SCALE;
    ctx.fillStyle = "#333";
    ctx.font = `${18 * S}px Arial`;
    ctx.textAlign = "center";
    const time = new Date().toLocaleString();
    //kenang-kenangan teks lama (Expo Teknik Komputer 2026): "Expo Tekkom Undip 2026 - SMIKOLE"
    ctx.fillText(
        "Semhas Ayam 2026",
        canvas.width / 2,
        canvas.height - 35 * S
    );
    ctx.font = `${14 * S}px Arial`;
    ctx.fillText(
        time,
        canvas.width / 2,
        canvas.height - 15 * S
    );
    downloadFinal();
}

fetch("http://localhost:3000")
    .then(res => res.text())
    .then(data => {
        console.log("FROM BACKEND:");
        console.log(data);
    })
    .catch(err => {
        console.error(err);
    });

    async function loadPhotos() {
        try{
            const response = await fetch(
              "http://localhost:3000/photos"  
            );

            const data = await response.json();

            console.log("Data Dari Backend");
            console.log(data);
        }
        catch(err){
            console.log(err);
        }
    }
    loadPhotos();
