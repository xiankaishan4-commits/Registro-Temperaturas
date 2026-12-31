package com.shanfoodsgroup.temperaturas;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

/** Explicit update checks. No measurement data is sent to GitHub. */
public final class UpdateBridge {
    static final String REPO = "https://github.com/xiankaishan4-commits/Registro-Temperaturas/releases/";
    private static final String RELEASES_API = "https://api.github.com/repos/xiankaishan4-commits/Registro-Temperaturas/releases";
    private final Activity activity;
    private final WebView web;
    private final AtomicBoolean busy = new AtomicBoolean();
    private final ApkUpdater updater;
    UpdateBridge(Activity activity, WebView web, ApkUpdater updater) {
        this.activity = activity;
        this.web = web;
        this.updater = updater;
    }

    @JavascriptInterface public void install(String tag, String hash) {
        activity.runOnUiThread(() -> {
            if (!activity.isDestroyed() && !activity.isFinishing()) updater.request(tag, hash);
        });
    }

    @JavascriptInterface public String getVersionName() { return BuildConfig.VERSION_NAME; }

    @JavascriptInterface public void check(int requestId, boolean beta, int page) {
        if (!busy.compareAndSet(false, true)) return;
        new Thread(() -> {
            HttpURLConnection connection = null;
            JSONObject result;
            try {
                String endpoint = RELEASES_API + (beta ? "?per_page=30&page=" + page : "/latest");
                connection = (HttpURLConnection) new URL(endpoint).openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(8000);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                connection.setRequestProperty("User-Agent", "Registro-Temperaturas/" + BuildConfig.VERSION_NAME);
                int code = connection.getResponseCode();
                if (code != 200) throw new java.io.IOException("GitHub HTTP " + code);
                try (InputStream in = connection.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[8192]; int n;
                    long deadline = android.os.SystemClock.elapsedRealtime() + 10000;
                    while ((n = in.read(buffer)) != -1) {
                        if (out.size() + n > 1024 * 1024 || android.os.SystemClock.elapsedRealtime() > deadline)
                            throw new java.io.IOException("Respuesta demasiado grande o lenta");
                        out.write(buffer, 0, n);
                    }
                    String response = out.toString(StandardCharsets.UTF_8.name());
                    result = beta ? new JSONObject().put("releases", new JSONArray(response)) : new JSONObject(response);
                }
            } catch (Exception e) {
                result = new JSONObject();
                try { result.put("error", e instanceof java.net.UnknownHostException ? "Sin conexión a Internet" : "Error de conexión o consulta a GitHub"); }
                catch (org.json.JSONException ignored) { }
            } finally {
                if (connection != null) connection.disconnect();
                busy.set(false);
            }
            final String json = result.toString();
            activity.runOnUiThread(() -> {
                if (!activity.isDestroyed()) web.evaluateJavascript("window.RTUpdates && window.RTUpdates.receive(" + requestId + "," + json + ");", null);
            });
        }, "release-check").start();
    }

    @JavascriptInterface public void openRelease(String url) {
        if (url == null || !url.startsWith(REPO)) return;
        String suffix = url.substring(REPO.length());
        String version = "v[0-9]+[.][0-9]+[.][0-9]+(?:-beta[.][1-9][0-9]*)?";
        if (!suffix.matches("tag/" + version) &&
                !suffix.matches("download/(" + version + ")/Registro_Temperaturas_\\1_Firmado[.]apk")) return;
        activity.runOnUiThread(() -> {
            try { activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
            catch (android.content.ActivityNotFoundException e) {
                android.widget.Toast.makeText(activity, "No hay navegador disponible", android.widget.Toast.LENGTH_LONG).show();
            }
        });
    }
}
