# Paperdesk

Paperdesk turns document photos into straightened scans. Import JPEG, PNG, WebP, or HEIC images, adjust each page, and download a PDF or image file. OpenCV.js, the HEIC decoder, and the other runtime assets are served by Vite from the local project. With no project open, images and settings are held in the browser session. SWR caches recent processed previews in memory so revisiting a page or adjustment can reuse its result.

## Run locally

Use Node.js 22.12+ and npm.

```sh
npm install
npm run dev
```

Open the localhost URL printed by Vite. Use a recent browser with Web Workers, WebAssembly, and OffscreenCanvas support. Once the dependencies are installed, the app runs without internet access.

```sh
npm run build
npm run preview
```

`npm run build` type-checks and builds the app into `dist/`. `npm run preview` serves that build locally.

## Save to a project folder

1. On the **Projects** homepage, choose **New project**, enter a name, and choose the parent folder. Paperdesk creates a new folder with that name. Any pages in the current unsaved session are added to the new project.
2. Import or edit pages. Wait for **Saved to project** before closing the tab. The folder contains `originals/` with the unmodified photos, `scans/` with the processed full-resolution PNG files, and `paperdesk.json` with page order and editable settings. Removing a page from the editor keeps its existing files on disk.
3. Use **Open folder** to add a project created earlier, or select a project already listed on the homepage. After a reload, the browser asks you to select that folder again. Use **Export** while a project is open to save PDFs or other image formats to its `exports/` folder.

Use Chrome or Edge on localhost for project folders. Grant read and write access when the browser prompts.

## Scan a document

1. Open a project or choose **Quick scan** from the homepage. Drop one or more photos into the workspace, choose **Import images**, or start with **Try a sample**. Imports start with automatic perspective correction and the **Clean white paper** preset.
2. Select a page to edit it. Use **Crop** to move the four corners and **Apply crop** to confirm them. Use **Compare** to see the full source photo beside the scan. The **Slider** view compares original tones with enhanced tones using the same crop and rotation.
3. Drag the page thumbnails or use the arrow buttons to reorder pages. **Reset** restores the selected page's automatic crop and default settings.
4. Choose **Export** to set the format, paper size, resolution, and pages. PDF and JPEG use adjustable image quality. PNG is lossless. Fixed paper sizes fit the scan at the chosen DPI and add white space only as needed to preserve its aspect ratio. Original dimensions keep the full rectified pixel size, with DPI determining the physical size. For a session without a project, download your exports before reloading or closing the tab.

The **Black and white** preset uses a threshold. For color stamps, faint ink, or pencil, compare with the original and use a color or grayscale preset if it retains more detail.
