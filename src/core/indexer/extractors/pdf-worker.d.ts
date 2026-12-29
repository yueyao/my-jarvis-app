// PDF.js publishes types for the main entry only. Importing the worker for
// side effects registers its local message handler in an Electron utilityProcess.
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs'
