package com.shanfoodsgroup.temperaturas;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.Settings;
import android.webkit.WebView;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;

/** Starts only on a user action. Android always asks for installation consent. */
final class ApkUpdater {
    private static final long MAX_BYTES = 64L * 1024 * 1024;
    private final Activity activity;
    private final WebView web;
    // Access these fields only on the activity thread.
    private boolean busy;
    private boolean visible;
    private Runnable afterSettings;
    private File ready;

    ApkUpdater(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    void onPause() { visible = false; }

    void onResume() {
        visible = true;
        Runnable pending = afterSettings;
        afterSettings = null;
        if (pending != null) {
            if (activity.getPackageManager().canRequestPackageInstalls()) pending.run();
            else status("Permiso no concedido. Pulsa de nuevo para autorizar la actualización.", false);
        } else if (ready != null) {
            showInstaller();
        }
    }

    private void status(String message, boolean running) {
        busy = running;
        if (!activity.isDestroyed() && !activity.isFinishing()) {
            web.evaluateJavascript("window.RTUpdates && window.RTUpdates.installStatus("
                    + JSONObject.quote(message) + "," + running + ");", null);
        }
    }

    void request(String tag, String hash) {
        if (busy) return;
        if (!visible || tag == null || !tag.matches("v[0-9]+\\.[0-9]+\\.[0-9]+(-beta\\.[1-9][0-9]*)?")
                || hash == null || !hash.matches("sha256:[a-f0-9]{64}")) {
            status("Datos de actualización no válidos. Vuelve a buscar.", false);
            return;
        }
        // Never accept a URL or a file path supplied by the WebView.
        if (activity.getPackageManager().canRequestPackageInstalls()) {
            start(tag, hash);
            return;
        }
        status("Autoriza a Temperaturas a instalar actualizaciones y vuelve a la aplicación.", true);
        afterSettings = () -> start(tag, hash);
        try {
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + BuildConfig.APPLICATION_ID)));
        } catch (RuntimeException e) {
            afterSettings = null;
            status("No se pudo abrir el permiso de instalación de Android.", false);
        }
    }

    private void start(String tag, String hash) {
        status("Descargando y verificando " + tag + "…", true);
        new Thread(() -> {
            File tmp = null;
            try {
                File cache = activity.getCacheDir();
                File[] stale = cache.listFiles((dir, name) ->
                        name.matches("(rt_incoming_|verified_update_)[0-9]+\\.apk"));
                if (stale != null) for (File old : stale) {
                    if (old.lastModified() < System.currentTimeMillis() - 86400000L) old.delete();
                }
                tmp = File.createTempFile("rt_incoming_", ".apk", cache);
                download(tmp, tag, hash);
                verifyPackage(tmp, tag);
                File verified = new File(cache, "verified_update_" + System.currentTimeMillis() + ".apk");
                if (!tmp.renameTo(verified)) throw new IOException();
                tmp = null;
                activity.runOnUiThread(() -> {
                    if (activity.isDestroyed() || activity.isFinishing()) {
                        verified.delete();
                        return;
                    }
                    ready = verified;
                    if (visible) showInstaller();
                });
            } catch (Exception error) {
                String msg = error instanceof SecurityException
                        ? "El APK no supera la verificación de archivo, versión o firma. Instalación cancelada."
                        : "No se pudo descargar la actualización. Comprueba la conexión y el espacio disponible.";
                activity.runOnUiThread(() -> status(msg, false));
            } finally {
                if (tmp != null) tmp.delete();
            }
        }, "verified-apk-download").start();
    }

    private static void download(File file, String tag, String hash) throws Exception {
        URL url = new URL(UpdateBridge.REPO + "download/" + tag + "/Registro_Temperaturas_" + tag + "_Firmado.apk");
        long deadline = SystemClock.elapsedRealtime() + 120000;
        for (int hop = 0; hop < 5; hop++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null
                    || (url.getPort() != -1 && url.getPort() != 443)
                    || !("github.com".equals(host) || "release-assets.githubusercontent.com".equals(host)
                    || "objects.githubusercontent.com".equals(host))) throw new SecurityException();
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            try {
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setConnectTimeout(12000);
                conn.setReadTimeout(20000);
                conn.setRequestProperty("Accept-Encoding", "identity");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String next = conn.getHeaderField("Location");
                    if (next == null) throw new IOException();
                    url = new URL(url, next);
                    continue;
                }
                if (code != 200 || conn.getContentLengthLong() > MAX_BYTES) throw new IOException();
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream input = conn.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
                    byte[] buf = new byte[32768];
                    long total = 0;
                    int count;
                    while ((count = input.read(buf)) != -1) {
                        total += count;
                        if (total > MAX_BYTES || SystemClock.elapsedRealtime() > deadline) throw new IOException();
                        digest.update(buf, 0, count);
                        out.write(buf, 0, count);
                    }
                }
                byte[] expected = new byte[32];
                for (int i = 0; i < expected.length; i++) {
                    int pos = 7 + i * 2;
                    expected[i] = (byte) Integer.parseInt(hash.substring(pos, pos + 2), 16);
                }
                if (!MessageDigest.isEqual(digest.digest(), expected)) throw new SecurityException();
                return;
            } finally {
                conn.disconnect();
            }
        }
        throw new IOException();
    }

    @SuppressWarnings("deprecation") // minSdk 29 lacks the API 33 PackageInfoFlags overloads.
    private void verifyPackage(File file, String tag) throws PackageManager.NameNotFoundException {
        PackageManager pm = activity.getPackageManager();
        PackageInfo installed = pm.getPackageInfo(BuildConfig.APPLICATION_ID, PackageManager.GET_SIGNING_CERTIFICATES);
        PackageInfo candidate = pm.getPackageArchiveInfo(file.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
        if (candidate == null || !installed.packageName.equals(candidate.packageName)
                || !tag.substring(1).equals(candidate.versionName)
                || candidate.getLongVersionCode() <= installed.getLongVersionCode()
                || installed.signingInfo == null || candidate.signingInfo == null) throw new SecurityException();
        Signature[] known = installed.signingInfo.getApkContentsSigners();
        if (known == null || known.length == 0
                || !Arrays.equals(known, candidate.signingInfo.getApkContentsSigners())) throw new SecurityException();
    }

    private void showInstaller() {
        File apk = ready;
        ready = null;
        Uri uri = new Uri.Builder().scheme("content").authority(BuildConfig.APPLICATION_ID + ".backups")
                .appendPath(apk.getName()).build();
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            status("APK verificado. Confirma «Actualizar» en Android. Si cancelas, puedes volver a intentarlo.", false);
        } catch (RuntimeException e) {
            apk.delete();
            status("No se pudo abrir el instalador de Android. Comprueba los permisos.", false);
        }
    }
}
