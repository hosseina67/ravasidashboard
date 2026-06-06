import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import 'vazirmatn/Vazirmatn-font-face.css'; // لود لوکال فونت وزیر
import './index.css'; // فایل استایل تلویند

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error("Could not find root element");

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);