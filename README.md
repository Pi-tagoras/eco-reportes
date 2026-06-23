# EcoReportes 💧

App móvil estilo Uber para **reportar y resolver fuentes de agua contaminadas**.

- 🧍 **Ciudadano** — crea reportes con foto, ubicación en mapa y comisión en USD
- 🛠️ **Técnico** — acepta reportes pendientes, los culmina y recibe calificación

Incluye autenticación con JWT, mapa interactivo (Leaflet), notificaciones, calificación 1‑5 estrellas, diseño mobile‑first y **soporte PWA** (instalable como app desde Chrome).

---

## 1. Ejecutar en local (modo web)

Requisito: **Node.js 18 o superior** ([nodejs.org](https://nodejs.org/))

```bash
cd eco-reportes
npm install
npm start
```

Abre **http://localhost:3000**.

Los datos persisten en `./data/db.json` y las fotos en `./data/photos/`. Para resetear, borra la carpeta `data/`.

---

## 2. Instalarla como app móvil (PWA — ⭐ más rápido)

EcoReportes está configurada como **Progressive Web App**: se instala en la pantalla de inicio del celular y se abre sin barras del navegador, igual que una app nativa.

### En Android (Chrome)
1. Asegúrate de que la app esté corriendo (`npm start`) y tu teléfono esté en la **misma red Wi‑Fi** que la computadora.
2. Busca la IP de tu computadora:
   - Windows: `ipconfig` → "Dirección IPv4"
   - macOS/Linux: `ifconfig` o `ip addr` → algo como `192.168.x.x`
3. En el celular abre Chrome y entra a `http://192.168.x.x:3000`
4. Menú ⋮ → **"Instalar app"** o **"Agregar a pantalla de inicio"**
5. Listo: aparece el ícono 💧 EcoReportes en tu pantalla de inicio

### En iPhone (Safari)
1. Mismo paso 1–3
2. Botón compartir 📤 → **"Agregar a pantalla de inicio"**

---

## 3. Generar APK real (Android instalable)

El archivo APK requiere un build nativo de Android. Te dejo **dos rutas**, elige la que prefieras.

### Opción A — PWABuilder (online, sin instalar nada) ⭐ recomendada

1. Publica la app en una URL pública con HTTPS (cualquier hosting funciona: Vercel, Render, Railway, Fly.io, Cloudflare Pages con Workers, etc.)
2. Entra a **https://www.pwabuilder.com**
3. Pega la URL de tu app y haz clic en *Start*
4. Sección **Android** → *Generate Package* → descarga el APK
5. Instálalo en tu Android (activa "Permitir orígenes desconocidos" en Ajustes → Seguridad)

### Opción B — Capacitor (local, con Android Studio)

Necesitas instalar previamente: [JDK 17](https://adoptium.net/) y [Android Studio](https://developer.android.com/studio).

```bash
cd eco-reportes
# 1. Instala Capacitor
npm install @capacitor/core @capacitor/cli @capacitor/android

# 2. Inicializa el proyecto Capacitor (responde con los datos sugeridos)
npx cap init "EcoReportes" "app.ecoreportes.mobile" --web-dir=public

# 3. Añade plataforma Android
npx cap add android

# 4. Sincroniza
npx cap sync android

# 5. Abre Android Studio
npx cap open android
```

En Android Studio:
- *Build* → *Build Bundle(s)/APK(s)* → *Build APK(s)*
- El APK aparece en `android/app/build/outputs/apk/debug/app-debug.apk`

⚠️ **Importante**: Capacitor empaqueta el front-end estático (`public/`). Para que la app funcione dentro del APK también necesitas que el **servidor Node** sea accesible desde el teléfono — déjalo corriendo en tu computadora o súbelo a un hosting. En `capacitor.config.json` agrega:
```json
{ "server": { "url": "http://192.168.x.x:3000", "cleartext": true } }
```
…sustituyendo por la IP/URL donde corra tu `npm start`.

---

## Variables de entorno

| Variable | Por defecto | Para qué sirve |
|---|---|---|
| `PORT` | `3000` | Puerto del servidor |
| `JWT_SECRET` | autogenerado | Clave para firmar sesiones (cámbiala en producción) |
| `DATA_DIR` | `./data` | Carpeta donde se guardan los datos |
| `USE_MEMORY_DB` | — | Si vale `1`, usa solo memoria (datos volátiles) |
| `DATABASE_URL` | — | Si se define (`mysql://…`), usa MySQL/TiDB |

---

## Estructura

```
eco-reportes/
├── server.js              # Express: API REST, auth, multer
├── db.js                  # Selector de backend
├── db.file.js             # JSON local (por defecto)
├── db.memory.js           # Memoria volátil
├── db.mysql.js            # MySQL/TiDB (producción)
├── package.json
├── public/
│   ├── index.html         # SPA + login
│   ├── css/styles.css     # Diseño móvil tipo Uber
│   ├── js/app.js          # Frontend
│   ├── icon.svg           # Ícono de la app
│   ├── manifest.webmanifest
│   └── sw.js              # Service worker (PWA offline)
└── data/                  # Se crea al arrancar
    ├── db.json
    └── photos/
```

---

## Stack

Express · bcryptjs · jsonwebtoken · multer · Leaflet 1.9 · tiles CARTO Voyager · Plus Jakarta + Inter (Google Fonts).

## Licencia

Uso libre para proyectos educativos y personales.
