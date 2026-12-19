package mx.ammedinas.cabina;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebResourceError;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;

import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import android.provider.Settings;
import java.io.FileInputStream;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;

/**
 * Cabina 360 · AM Medinas
 * Abre la cabina web y convierte el botón del control negro (que el teléfono recibe como "volumen")
 * en el botón INICIAR de la cabina. Los botones de volumen del propio celular siguen funcionando normal.
 */
public class MainActivity extends Activity {

    private static final String BASE = "https://ammedinas.github.io/am-medinas/";
    private static final String AUTORIDAD = "mx.ammedinas.cabina.archivos";
    private static final int PERMISOS = 360;
    private String VERSION_APP = "2.0";

    private WebView web;
    private PermissionRequest pendiente;
    private final ArrayList<Uri> listos = new ArrayList<>();
    private final ArrayList<String> tipos = new ArrayList<>();

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0xFF0A0F36));   // nunca negro ni blanco al abrir

        prepararCopiaLocal();
        web = new WebView(this);
        web.setBackgroundColor(0xFF0A0F36);   // fondo de la cabina (nunca pantalla blanca)
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " CabinaAMM360App/3");
        web.addJavascriptInterface(new Puente(), "AMMApp");

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest r) {
                runOnUiThread(() -> {
                    if (tieneCamara()) r.grant(r.getResources());
                    else { pendiente = r; pedirPermisos(); }
                });
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                String h = u.getHost() == null ? "" : u.getHost();
                if (h.endsWith("ammedinas.github.io") || h.endsWith("script.google.com") || h.endsWith("googleusercontent.com")
                        || h.endsWith("login.microsoftonline.com") || h.endsWith("login.live.com") || h.endsWith("account.live.com") || h.endsWith("microsoft.com")) return false;   // inicio de sesión de OneDrive dentro de la app
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { /* sin app para abrirlo */ }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                return respaldo(req.getUrl());
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                // sin señal en el salón: se abre la copia de respaldo que viene dentro de la app
                if (req.isForMainFrame() && !sinRed) {
                    sinRed = true;
                    final String u = req.getUrl().toString();
                    runOnUiThread(() -> { Toast.makeText(MainActivity.this, "Sin internet: se abre la cabina de respaldo", Toast.LENGTH_LONG).show(); web.loadUrl(u); });
                }
            }

            // si Android cerró el motor de la página (poca memoria o mucho tiempo en segundo plano), se vuelve a armar sola
            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                runOnUiThread(MainActivity.this::rearmar);
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (url != null && url.contains("cabina.html")) {
                    preferencias().edit().putString("ultima", url).apply();
                }
            }
        });

        try {
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest req) { return respaldo(req.getUrl()); }
            });
        } catch (Exception ignored) { }

        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        setContentView(web);
        pantallaCompleta();

        try { VERSION_APP = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception ignored) { }
        cargarFresca(destino(getIntent()));   // siempre la última versión publicada
        revisarActualizacion();               // si hay algo nuevo publicado, aparece el aviso "Actualización disponible"
        if (!tieneCamara()) pedirPermisos();
        revisarSalud(6000);
        Toast.makeText(this, "App Cabina 360 lista: el control negro inicia la toma", Toast.LENGTH_LONG).show();
    }

    // ---------------- el control negro: "volumen" de un dispositivo Bluetooth = INICIAR
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        boolean volumen = k == KeyEvent.KEYCODE_VOLUME_UP || k == KeyEvent.KEYCODE_VOLUME_DOWN;
        boolean camara = k == KeyEvent.KEYCODE_CAMERA || k == KeyEvent.KEYCODE_FOCUS;
        if (volumen || camara) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
                InputDevice d = e.getDevice();
                String origen = d == null ? "control" : d.getName();
                Toast.makeText(this, "📸 INICIAR · " + (k == KeyEvent.KEYCODE_VOLUME_DOWN ? "Vol −" : k == KeyEvent.KEYCODE_VOLUME_UP ? "Vol +" : "Cámara") + " · " + origen, Toast.LENGTH_SHORT).show();
                disparar();
            }
            return true;   // el volumen NO cambia mientras la app está abierta
        }
        return super.dispatchKeyEvent(e);
    }

    // respaldo: si algún equipo manda el botón por aquí, tampoco cambia el volumen
    @Override
    public boolean onKeyDown(int k, KeyEvent e) {
        if (k == KeyEvent.KEYCODE_VOLUME_UP || k == KeyEvent.KEYCODE_VOLUME_DOWN) return true;
        return super.onKeyDown(k, e);
    }

    @Override
    public boolean onKeyUp(int k, KeyEvent e) {
        if (k == KeyEvent.KEYCODE_VOLUME_UP || k == KeyEvent.KEYCODE_VOLUME_DOWN) return true;
        return super.onKeyUp(k, e);
    }

    private void disparar() {
        web.requestFocus();
        web.evaluateJavascript("(function(){var o={key:'Enter',code:'ControlNegro',keyCode:13,which:13,bubbles:true};"
                + "window.dispatchEvent(new KeyboardEvent('keydown',o));window.dispatchEvent(new KeyboardEvent('keyup',o));})();", null);
    }

    // ---------------- puente con la página: guardar en galería y compartir (WhatsApp, Bluetooth, redes)
    private class Puente {
        @JavascriptInterface
        public String version() { return "1"; }

        @JavascriptInterface
        public String versionApp() { return VERSION_APP; }

        @JavascriptInterface
        public String versionWeb() { return webLocal(); }

        @JavascriptInterface
        public void buscarActualizacion() { runOnUiThread(() -> revisarActualizacion(true)); }

        @JavascriptInterface
        public void usarBotonesDelCelular(boolean si) { preferencias().edit().putBoolean("todos", si).apply(); }

        @JavascriptInterface
        public String guardar(String b64, String nombre, String mime) {
            final byte[] datos;
            try { datos = Base64.decode(b64, Base64.DEFAULT); } catch (Exception ex) { return "error: " + ex.getMessage(); }
            new Thread(() -> { try { enGaleria(datos, nombre, mime); } catch (Exception ignored) { } }).start();   // en segundo plano: la cabina no se traba
            return "ok";
        }

        @JavascriptInterface
        public void limpiar() {
            synchronized (listos) { listos.clear(); tipos.clear(); porPreparar.clear(); }
        }

        @JavascriptInterface
        public String preparar(String b64, String nombre, String mime) {
            try {
                byte[] datos = Base64.decode(b64, Base64.DEFAULT);
                synchronized (listos) { porPreparar.add(new Object[]{datos, nombre, mime}); }
                return "ok";
            } catch (Exception ex) {
                return "error: " + ex.getMessage();
            }
        }

        @JavascriptInterface
        public String compartir(String texto, String paquete) { return compartirA(texto, paquete, ""); }

        @JavascriptInterface
        public String compartirA(String texto, String paquete, String numero) {
            final ArrayList<Object[]> trabajo;
            synchronized (listos) { trabajo = new ArrayList<>(porPreparar); porPreparar.clear(); }
            if (trabajo.isEmpty()) return "error: no hay archivos";
            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Preparando fotos y video…", Toast.LENGTH_SHORT).show());
            new Thread(() -> {
                ArrayList<Uri> uris = new ArrayList<>();
                ArrayList<String> mimes = new ArrayList<>();
                for (Object[] t : trabajo) {
                    try { uris.add(enGaleria((byte[]) t[0], (String) t[1], (String) t[2])); mimes.add(limpiarMime((String) t[2], (String) t[1])); }
                    catch (Exception ignored) { }
                }
                if (uris.isEmpty()) { runOnUiThread(() -> Toast.makeText(MainActivity.this, "No se pudieron preparar los archivos", Toast.LENGTH_LONG).show()); return; }
                enviar(uris, mimes, texto, paquete, numero);
            }).start();
            return "ok";
        }
    }

    private void enviar(ArrayList<Uri> uris, ArrayList<String> mimes, String texto, String paquete, String numero) {
        {
            boolean imagenes = true, videos = true;
            for (String t : mimes) { if (!t.startsWith("image")) imagenes = false; if (!t.startsWith("video")) videos = false; }
            final String app = instalada(paquete) ? paquete
                    : ("com.whatsapp".equals(paquete) && instalada("com.whatsapp.w4b") ? "com.whatsapp.w4b" : null);
            final boolean whats = app != null && app.startsWith("com.whatsapp");

            final Intent i;
            if (uris.size() == 1) {
                i = new Intent(Intent.ACTION_SEND);
                i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                i.setType(mimes.get(0));
            } else {
                i = new Intent(Intent.ACTION_SEND_MULTIPLE);
                i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                i.setType(imagenes ? "image/*" : videos ? "video/*" : "*/*");
                if (!imagenes && !videos) i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
            }
            // WhatsApp: solo fotos y video (con texto, a veces manda solo el texto)
            if (!whats && app == null && texto != null && !texto.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, texto);
            ClipData clip = ClipData.newRawUri("", uris.get(0));
            for (int n = 1; n < uris.size(); n++) clip.addItem(new ClipData.Item(uris.get(n)));
            i.setClipData(clip);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String digitos = numero == null ? "" : numero.replaceAll("\\D", "");
            if (whats && digitos.length() >= 10) {                    // abre directo el chat de ese número
                if (digitos.length() == 10) digitos = "52" + digitos;
                i.putExtra("jid", digitos + "@s.whatsapp.net");
            }

            final int cuantos = uris.size();
            runOnUiThread(() -> {
                Toast.makeText(MainActivity.this, "Abriendo " + (whats ? "WhatsApp" : "compartir") + " con " + cuantos + " archivos", Toast.LENGTH_SHORT).show();
                try {
                    if (app != null) { i.setPackage(app); startActivity(i); }
                    else startActivity(Intent.createChooser(i, "Enviar con…").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                } catch (Exception ex) {
                    i.setPackage(null);
                    try { startActivity(Intent.createChooser(i, "Enviar con…")); }
                    catch (Exception ex2) { Toast.makeText(MainActivity.this, "No se pudo compartir", Toast.LENGTH_LONG).show(); }
                }
            });
        }
    }

    // ---------------- archivos en la Galería (AM Medinas 360): WhatsApp y cualquier app los pueden leer
    private final HashMap<String, Uri> enGaleriaYa = new HashMap<>();
    private final ArrayList<Object[]> porPreparar = new ArrayList<>();

    private static String limpiarMime(String mime, String nombre) {
        String m = mime == null ? "" : mime.split(";")[0].trim();
        String n = nombre == null ? "" : nombre.toLowerCase();
        if (n.endsWith(".mp4")) return "video/mp4";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        return m.isEmpty() ? "application/octet-stream" : m;
    }

    private synchronized Uri enGaleria(byte[] datos, String nombre, String mimeOriginal) throws Exception {
        String clave = nombre + ":" + datos.length;
        Uri ya = enGaleriaYa.get(clave);
        if (ya != null) return ya;

        String mime = limpiarMime(mimeOriginal, nombre);
        boolean video = mime.startsWith("video");
        if (video && mime.equals("video/mp4")) datos = mp4Normal(datos);   // MP4 "por partes" → MP4 normal que WhatsApp sí reproduce

        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, nombre);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/AM Medinas 360");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri coleccion = video
                ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        ContentResolver cr = getContentResolver();
        Uri u = cr.insert(coleccion, v);
        if (u == null) throw new Exception("no se pudo crear el archivo en la Galería");
        try (OutputStream o = cr.openOutputStream(u)) { if (o != null) o.write(datos); }
        v.clear();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(u, v, null, null);
        enGaleriaYa.put(clave, u);
        return u;
    }

    private byte[] mp4Normal(byte[] datos) {
        File dir = new File(getCacheDir(), "video");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File ent = new File(dir, "entrada.mp4"), sal = new File(dir, "salida.mp4");
        MediaExtractor ex = new MediaExtractor();
        MediaMuxer mx = null;
        try {
            try (FileOutputStream o = new FileOutputStream(ent)) { o.write(datos); }
            ex.setDataSource(ent.getAbsolutePath());
            mx = new MediaMuxer(sal.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            int n = ex.getTrackCount();
            int[] pistas = new int[n];
            int validas = 0;
            for (int t = 0; t < n; t++) {
                MediaFormat f = ex.getTrackFormat(t);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m != null && (m.startsWith("video/") || m.startsWith("audio/"))) { ex.selectTrack(t); pistas[t] = mx.addTrack(f); validas++; }
                else pistas[t] = -1;
            }
            if (validas == 0) return datos;
            mx.start();
            ByteBuffer buf = ByteBuffer.allocate(16 * 1024 * 1024);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            long base = -1;
            long[] anterior = new long[n];                          // cada pista (video y música) con sus propios tiempos
            java.util.Arrays.fill(anterior, -1);
            while (true) {
                int tam = ex.readSampleData(buf, 0);
                if (tam < 0) break;
                int t = ex.getSampleTrackIndex();
                long ts = ex.getSampleTime();
                if (base < 0) base = ts;
                long pts = Math.max(0, ts - base);
                if (t >= 0 && t < n) { if (pts <= anterior[t]) pts = anterior[t] + 1; anterior[t] = pts; }   // tiempos siempre crecientes por pista
                info.set(0, tam, pts, (ex.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0 ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0);
                if (t >= 0 && pistas[t] >= 0) mx.writeSampleData(pistas[t], buf, info);
                ex.advance();
            }
            mx.stop();
            mx.release(); mx = null;
            byte[] r = new byte[(int) sal.length()];
            try (FileInputStream in = new FileInputStream(sal)) { int off = 0, k; while (off < r.length && (k = in.read(r, off, r.length - off)) > 0) off += k; }
            return r.length > 1000 ? r : datos;
        } catch (Exception e) {
            return datos;                                         // si no se puede convertir, se usa el original
        } finally {
            try { if (mx != null) mx.release(); } catch (Exception ignored) { }
            ex.release();
            //noinspection ResultOfMethodCallIgnored
            ent.delete();
            //noinspection ResultOfMethodCallIgnored
            sal.delete();
        }
    }

    private boolean instalada(String paquete) {
        if (paquete == null || paquete.isEmpty()) return false;
        try { getPackageManager().getPackageInfo(paquete, 0); return true; }
        catch (PackageManager.NameNotFoundException e) { return false; }
    }

    // ---------------- permisos, pantalla completa y navegación
    private SharedPreferences preferencias() { return getSharedPreferences("amm360", MODE_PRIVATE); }

    private boolean tieneCamara() { return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED; }

    private void pedirPermisos() { requestPermissions(new String[]{Manifest.permission.CAMERA}, PERMISOS); }

    @Override
    public void onRequestPermissionsResult(int codigo, String[] permisos, int[] resultados) {
        super.onRequestPermissionsResult(codigo, permisos, resultados);
        if (pendiente != null) {
            if (tieneCamara()) pendiente.grant(pendiente.getResources()); else pendiente.deny();
            pendiente = null;
        } else if (tieneCamara()) {
            web.reload();
        }
    }

    @SuppressWarnings("deprecation")
    private void pantallaCompleta() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean foco) {
        super.onWindowFocusChanged(foco);
        if (foco) pantallaCompleta();
    }

    // la URL con una marca de tiempo: el celular nunca usa una copia vieja de la cabina
    private String fresca(String url) {
        Uri u = Uri.parse(url);
        Uri.Builder b = u.buildUpon().clearQuery();
        for (String n : u.getQueryParameterNames()) {
            if (n.equals("v")) continue;
            for (String val : u.getQueryParameters(n)) b.appendQueryParameter(n, val);
        }
        b.appendQueryParameter("v", Long.toString(System.currentTimeMillis(), 36));
        return b.build().toString();
    }

    // la abrieron desde la página web (ammcabina://abrir): se queda en primer plano con la versión más reciente
    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        if (i != null && "ammcabina".equals(i.getScheme())) cargarFresca(destino(i));
    }

    // qué abrir: el evento que venía en la página web (si viene de ahí) o el último que se usó
    private String destino(Intent i) {
        try {
            Uri d = i == null ? null : i.getData();
            String u = d == null ? null : d.getQueryParameter("u");
            if (u != null && u.startsWith(BASE)) return u;
        } catch (Exception ignored) { }
        return preferencias().getString("ultima", BASE + "activar-cabina.html");
    }


    // ---------------- actualizaciones estilo Play Store: al entrar revisa y PREGUNTA si quieres actualizar
    //  · App nueva (APK)          → aviso "Actualización disponible" con botón ACTUALIZAR (descarga con barra e instala)
    //  · Cambios nuevos en la cabina (página) → aviso "Cambios nuevos": se descargan, se guardan en el celular y se abren
    // La cabina SIEMPRE se abre desde la copia guardada en el celular: nunca se queda en blanco por falta de señal.
    private volatile boolean revisando = false;
    private File apkNuevo = null;
    private String pospuestoApk = null, pospuestoWeb = null;   // "Más tarde": no vuelve a preguntar hasta que entres de nuevo
    private android.app.AlertDialog aviso = null;

    private static boolean esMasNueva(String pub, String tengo) {
        try {
            String[] a = pub.trim().split("\\."), b = tengo.trim().split("\\.");
            for (int i = 0; i < Math.max(a.length, b.length); i++) {
                int x = i < a.length ? Integer.parseInt(a[i]) : 0, y = i < b.length ? Integer.parseInt(b[i]) : 0;
                if (x != y) return x > y;
            }
        } catch (Exception ignored) { }
        return false;
    }

    private byte[] bajar(String ruta, int espera) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(BASE + ruta + (ruta.contains("?") ? "&" : "?") + "v=" + System.currentTimeMillis()).openConnection();
            c.setUseCaches(false); c.setConnectTimeout(espera); c.setReadTimeout(espera);
            c.setRequestProperty("Cache-Control", "no-cache");
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) { return leerTodo(in); }
        } catch (Exception e) { return null; }
    }

    private String leerTexto(String archivo) {
        byte[] b = bajar("descargas/" + archivo, 8000);
        try { return b == null ? null : new String(b, "UTF-8").trim(); } catch (Exception e) { return null; }
    }

    private void revisarActualizacion() { revisarActualizacion(false); }

    private void revisarActualizacion(final boolean manual) {
        if (revisando || isFinishing()) return;
        if (!hayInternet()) { if (manual) Toast.makeText(this, "Sin internet: no se puede revisar ahora", Toast.LENGTH_LONG).show(); return; }
        revisando = true;
        new Thread(() -> {
            boolean hubo = false;
            try {
                String pub = leerTexto("version.txt");
                if (pub != null && esMasNueva(pub, VERSION_APP) && (manual || !pub.equals(pospuestoApk))) {
                    String notas = leerTexto("novedades.txt");
                    hubo = true;
                    runOnUiThread(() -> avisoApk(pub, notas));
                    return;
                }
                String web = leerTexto("cabina-version.txt");
                if (web != null && web.matches("[0-9a-f]{6,40}") && !web.equals(webLocal()) && (manual || !web.equals(pospuestoWeb))) {
                    hubo = true;
                    runOnUiThread(() -> avisoWeb(web));
                }
            } finally {
                revisando = false;
                if (manual && !hubo) runOnUiThread(() -> Toast.makeText(this, "✔ Ya tienes la versión más reciente", Toast.LENGTH_LONG).show());
            }
        }).start();
    }

    private boolean hayAvisoAbierto() { return aviso != null && aviso.isShowing(); }

    private void avisoApk(String pub, String notas) {
        if (isFinishing() || hayAvisoAbierto()) return;
        String texto = "Hay una versión nueva de la app Cabina 360.\n\nTienes: " + VERSION_APP + "\nNueva: " + pub
                + (notas != null && !notas.isEmpty() ? "\n\nNovedades: " + notas : "")
                + "\n\nAl terminar la descarga, Android te pedirá confirmar con \"Actualizar\".";
        aviso = new android.app.AlertDialog.Builder(this, android.app.AlertDialog.THEME_DEVICE_DEFAULT_DARK)
                .setTitle("⬆ Actualización disponible")
                .setMessage(texto)
                .setCancelable(false)
                .setPositiveButton("ACTUALIZAR", (d, w) -> descargarApk(pub))
                .setNegativeButton("Más tarde", (d, w) -> pospuestoApk = pub)
                .create();
        aviso.show();
    }

    private void avisoWeb(String web) {
        if (isFinishing() || hayAvisoAbierto()) return;
        aviso = new android.app.AlertDialog.Builder(this, android.app.AlertDialog.THEME_DEVICE_DEFAULT_DARK)
                .setTitle("⬆ Cambios nuevos en la cabina")
                .setMessage("Se publicaron mejoras en la Cabina 360.\n\nToca ACTUALIZAR para descargarlas (tarda unos segundos). Quedan guardadas en el celular y funcionan aunque no haya señal.")
                .setCancelable(false)
                .setPositiveButton("ACTUALIZAR", (d, w) -> descargarWeb(web))
                .setNegativeButton("Más tarde", (d, w) -> pospuestoWeb = web)
                .create();
        aviso.show();
    }

    // baja las páginas nuevas a una carpeta aparte; solo si TODAS llegaron completas reemplaza la copia del celular
    private void descargarWeb(String web) {
        final android.widget.ProgressBar barra = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        barra.setMax(PAGINAS.length);
        int m = (int) (24 * getResources().getDisplayMetrics().density);
        barra.setPadding(m, m / 2, m, m / 2);
        aviso = new android.app.AlertDialog.Builder(this, android.app.AlertDialog.THEME_DEVICE_DEFAULT_DARK)
                .setTitle("Descargando cambios de la cabina…")
                .setView(barra)
                .setCancelable(false)
                .create();
        aviso.show();
        new Thread(() -> {
            File nuevo = new File(getFilesDir(), "sitio-nuevo"), actual = new File(getFilesDir(), "sitio");
            borrar(nuevo);
            boolean bien = nuevo.mkdirs();
            for (int i = 0; bien && i < PAGINAS.length; i++) {
                String f = PAGINAS[i];
                byte[] b = bajar(f, 20000);
                if (b == null || b.length < 20) { bien = false; break; }
                if (f.endsWith(".html")) {
                    String t; try { t = new String(b, "UTF-8").toLowerCase(); } catch (Exception e) { t = ""; }
                    if (!t.contains("</html>")) { bien = false; break; }     // página cortada: no se usa
                }
                try (OutputStream o = new FileOutputStream(new File(nuevo, f))) { o.write(b); } catch (Exception e) { bien = false; break; }
                final int hechos = i + 1;
                runOnUiThread(() -> barra.setProgress(hechos));
            }
            final boolean listo;
            if (bien) {
                synchronized (CANDADO) {
                    borrar(actual);
                    listo = nuevo.renameTo(actual);
                }
                if (listo) preferencias().edit().putString("webLocal", web).apply();
            } else { borrar(nuevo); listo = false; }
            runOnUiThread(() -> {
                if (aviso != null) aviso.dismiss();
                if (listo) { Toast.makeText(this, "✔ Cabina actualizada", Toast.LENGTH_SHORT).show(); cargarFresca(destino(null)); }
                else Toast.makeText(this, "No se pudo descargar completo. Sigues con la versión guardada; intenta de nuevo con buena señal.", Toast.LENGTH_LONG).show();
            });
        }).start();
    }

    private static void borrar(File f) {
        if (f == null || !f.exists()) return;
        File[] hijos = f.listFiles();
        if (hijos != null) for (File h : hijos) borrar(h);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private void descargarApk(String pub) {
        final android.widget.ProgressBar barra = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        barra.setMax(100);
        barra.setIndeterminate(true);
        int m = (int) (24 * getResources().getDisplayMetrics().density);
        barra.setPadding(m, m / 2, m, m / 2);
        aviso = new android.app.AlertDialog.Builder(this, android.app.AlertDialog.THEME_DEVICE_DEFAULT_DARK)
                .setTitle("Descargando versión " + pub + "…")
                .setView(barra)
                .setCancelable(false)
                .create();
        aviso.show();
        new Thread(() -> {
            try {
                File dir = new File(getCacheDir(), "compartir"); dir.mkdirs();
                File apk = new File(dir, "CabinaAMM360-" + pub + ".apk");
                HttpURLConnection d = (HttpURLConnection) new URL(BASE + "descargas/CabinaAMM360.apk?v=" + pub + "-" + System.currentTimeMillis()).openConnection();
                d.setUseCaches(false); d.setConnectTimeout(15000); d.setReadTimeout(60000);
                final int total = d.getContentLength();
                try (InputStream in = d.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[65536]; int n; long llevo = 0; int ultimo = -1;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n); llevo += n;
                        if (total > 0) {
                            final int pct = (int) (llevo * 100 / total);
                            if (pct != ultimo) { ultimo = pct; runOnUiThread(() -> { barra.setIndeterminate(false); barra.setProgress(pct); }); }
                        }
                    }
                }
                apkNuevo = apk;
                runOnUiThread(() -> { if (aviso != null) aviso.dismiss(); instalarNuevo(); });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    if (aviso != null) aviso.dismiss();
                    Toast.makeText(this, "No se pudo descargar la actualización. Revisa el internet y vuelve a entrar.", Toast.LENGTH_LONG).show();
                });
            }
        }).start();
    }

    private static byte[] leerTodo(InputStream in) throws java.io.IOException {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); byte[] b = new byte[4096]; int n;
        while ((n = in.read(b)) > 0) o.write(b, 0, n); return o.toByteArray();
    }

    private void instalarNuevo() {
        if (apkNuevo == null || !apkNuevo.exists()) return;
        if (!getPackageManager().canRequestPackageInstalls()) {
            // una sola vez: Android pide permitir que esta app instale sus actualizaciones
            Toast.makeText(this, "Activa \"Permitir de esta fuente\" y regresa: la actualización sigue sola", Toast.LENGTH_LONG).show();
            try { startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
            return;   // al regresar (onResume) se vuelve a intentar
        }
        try {
            Uri u = FileProvider.getUriForFile(this, "mx.ammedinas.cabina.archivos", apkNuevo);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            apkNuevo = null;
        } catch (Exception e) { Toast.makeText(this, "No se pudo abrir la actualización", Toast.LENGTH_LONG).show(); }
    }

    // ---------------- actualización automática: cada vez que se abre el ícono se carga lo último publicado
    private long enPausaDesde = 0;

    private boolean hayInternet() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            NetworkCapabilities c = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (Exception e) { return true; }
    }

    // ---------------- RESPALDO SIN INTERNET: la cabina viene guardada dentro de la app (assets)
    private volatile boolean sinRed = false;
    private static final String MP = "/npm/@mediapipe/tasks-vision@0.10.14/";

    private static String tipoMime(String f) {
        String x = f.toLowerCase();
        if (x.endsWith(".html")) return "text/html";
        if (x.endsWith(".js") || x.endsWith(".mjs")) return "text/javascript";
        if (x.endsWith(".wasm")) return "application/wasm";
        if (x.endsWith(".json") || x.endsWith(".webmanifest")) return "application/json";
        if (x.endsWith(".png")) return "image/png";
        if (x.endsWith(".webp")) return "image/webp";
        if (x.endsWith(".jpg") || x.endsWith(".jpeg")) return "image/jpeg";
        if (x.endsWith(".css")) return "text/css";
        return "application/octet-stream";
    }

    private WebResourceResponse desdeAssets(String ruta) {
        try {
            InputStream in = getAssets().open(ruta);
            HashMap<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            h.put("Cache-Control", "no-store");
            String m = tipoMime(ruta);
            return new WebResourceResponse(m, m.startsWith("text/") || m.endsWith("json") ? "UTF-8" : null, 200, "OK", h, in);
        } catch (Exception e) { return null; }
    }

    // ---------------- COPIA DE LA CABINA EN EL CELULAR
    // Las páginas de la cabina se abren siempre desde el celular (al instante, con o sin señal):
    // primero la última descargada con ACTUALIZAR; si no hay, la que viene dentro de la app.
    private static final String[] PAGINAS = {"cabina.html", "activar-cabina.html", "app.html", "config.js", "cabina.webmanifest", "sw.js"};
    private static final Object CANDADO = new Object();

    private static boolean esPagina(String f) {
        for (String x : PAGINAS) if (x.equals(f)) return true;
        return false;
    }

    private String webLocal() { return preferencias().getString("webLocal", ""); }

    private String leerAsset(String ruta) {
        try (InputStream in = getAssets().open(ruta)) { return new String(leerTodo(in), "UTF-8").trim(); } catch (Exception e) { return ""; }
    }

    // app recién instalada o actualizada: se usa la cabina que trae esta versión de la app
    private void prepararCopiaLocal() {
        long codigo = 0;
        try { codigo = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode(); } catch (Exception ignored) { }
        SharedPreferences pr = preferencias();
        if (pr.getLong("apkCodigo", -1) != codigo) {
            synchronized (CANDADO) { borrar(new File(getFilesDir(), "sitio")); }
            pr.edit().putLong("apkCodigo", codigo).putString("webLocal", leerAsset("sitio/cabina-version.txt")).apply();
        }
    }

    private WebResourceResponse paginaLocal(String f) {
        synchronized (CANDADO) {
            File x = new File(getFilesDir(), "sitio/" + f);
            if (x.isFile() && x.length() > 0) {
                try {
                    HashMap<String, String> h = new HashMap<>();
                    h.put("Access-Control-Allow-Origin", "*");
                    h.put("Cache-Control", "no-store");
                    String m = tipoMime(f);
                    return new WebResourceResponse(m, m.startsWith("text/") || m.endsWith("json") ? "UTF-8" : null, 200, "OK", h, new FileInputStream(x));
                } catch (Exception ignored) { }
            }
        }
        return desdeAssets("sitio/" + f);
    }

    private WebResourceResponse respaldo(Uri u) {
        try {
            String h = u.getHost() == null ? "" : u.getHost();
            String p = u.getPath() == null ? "" : u.getPath();
            // IA del detector de rostro: siempre desde la app (más rápido y funciona sin señal)
            if (h.equals("cdn.jsdelivr.net") && p.startsWith(MP)) return desdeAssets("ia/" + p.substring(MP.length()));
            if (h.equals("storage.googleapis.com") && p.endsWith("/face_landmarker.task")) return desdeAssets("ia/face_landmarker.task");
            if (h.endsWith("ammedinas.github.io") && p.startsWith("/am-medinas/")) {
                String f = p.substring("/am-medinas/".length());
                if (f.isEmpty()) f = "activar-cabina.html";
                if (esPagina(f)) return paginaLocal(f);                                   // la cabina: siempre desde el celular
                if (sinRed || !hayInternet()) return desdeAssets("sitio/" + f);         // íconos, etc. sin señal
            }
        } catch (Exception ignored) { }
        return null;
    }

    private void cargarFresca(String url) {
        boolean red = hayInternet();
        if (red) sinRed = false;
        web.getSettings().setCacheMode(red ? WebSettings.LOAD_NO_CACHE : WebSettings.LOAD_CACHE_ELSE_NETWORK);
        web.loadUrl(fresca(url));
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (apkNuevo != null && getPackageManager().canRequestPackageInstalls()) { instalarNuevo(); }
        else if (enPausaDesde > 0 && System.currentTimeMillis() - enPausaDesde > 120000) {
            // volviste a entrar después de 2 minutos o más: se vuelve a preguntar aunque antes dijeras "Más tarde"
            pospuestoApk = null; pospuestoWeb = null;
            revisarActualizacion();
        } else if (enPausaDesde > 0 && System.currentTimeMillis() - enPausaDesde > 15000) {
            revisarActualizacion();   // entrada corta (no al volver al instante de WhatsApp): solo revisa, respeta "Más tarde"
        }
        enPausaDesde = 0;
        revisarSalud(1500);
    }

    // ---------------- la cabina siempre lista: al abrir o volver, revisa que la página responda; si no, la vuelve a cargar
    private final android.os.Handler reloj = new android.os.Handler(android.os.Looper.getMainLooper());
    private int saludFallas = 0;

    private static long ultimoRearme = 0;
    private void rearmar() {                                     // vuelve a crear la pantalla (máximo una vez cada 20 s)
        if (System.currentTimeMillis() - ultimoRearme < 20000) { cargarFresca(destino(null)); return; }
        ultimoRearme = System.currentTimeMillis();
        recreate();
    }

    @Override
    protected void onDestroy() { reloj.removeCallbacksAndMessages(null); try { web.destroy(); } catch (Exception ignored) { } super.onDestroy(); }

    private void revisarSalud(long espera) {
        reloj.removeCallbacksAndMessages("salud");
        reloj.postAtTime(() -> {
            if (isFinishing()) return;
            final boolean[] respondio = {false};
            try {
                web.evaluateJavascript("(function(){try{return window.__salud?window.__salud():(document.body&&document.body.innerText.length>20?'ok':'sin')}catch(e){return 'error'}})()", (r) -> {
                    respondio[0] = true;
                    if (r != null && r.contains("ok")) { saludFallas = 0; return; }
                    saludFallas++;
                    if (saludFallas <= 3) cargarFresca(destino(null)); else { saludFallas = 0; rearmar(); }
                    revisarSalud(5000);
                });
            } catch (Exception e) { rearmar(); return; }
            reloj.postAtTime(() -> { if (!respondio[0] && !isFinishing()) rearmar(); }, "salud", android.os.SystemClock.uptimeMillis() + 4000);   // la página no contesta: se rearma
        }, "salud", android.os.SystemClock.uptimeMillis() + espera);
    }

    @Override
    protected void onPause() { enPausaDesde = System.currentTimeMillis(); web.onPause(); super.onPause(); }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
