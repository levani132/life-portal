package one.lifeportal.app;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * LP-130: serves the bundled web app by address (BundleRoutes). Capacitor's own server answers
 * every address without an extension with index.html, so a request to the app's own origin is
 * rewritten to the file that answers it before Capacitor serves it. Files come from the APK's
 * assets, or from a folder once the live updater has switched to a downloaded bundle.
 */
class BundleWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;
    private final Map<String, Boolean> known = new ConcurrentHashMap<>();

    BundleWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        Uri local = Uri.parse(bridge.getLocalUrl());
        if (url.getHost() != null && url.getHost().equalsIgnoreCase(local.getHost()) && url.getScheme() != null && url.getScheme().equalsIgnoreCase(local.getScheme())) {
            String path = url.getPath() == null ? "/" : url.getPath();
            // LP-183: a file the app hands the page (a recorded video) is Capacitor's to serve.
            if (path.startsWith(Bridge.CAPACITOR_FILE_START)) return super.shouldInterceptRequest(view, request);
            String base = bridge.getServerBasePath();
            String resolved = BundleRoutes.resolve(path, file -> exists(base, file));
            if (!resolved.equals(path)) {
                request = new RoutedRequest(request, url.buildUpon().path(resolved).build());
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    private boolean exists(String base, String file) {
        return known.computeIfAbsent(base + file, key -> {
            if (base.startsWith("/")) return new File(base + file).isFile();
            try (InputStream ignored = bridge.getContext().getAssets().open(base + file)) {
                return true;
            } catch (IOException e) {
                return false;
            }
        });
    }

    /** The same request, asking for another path. */
    private static final class RoutedRequest implements WebResourceRequest {

        private final WebResourceRequest original;
        private final Uri url;

        RoutedRequest(WebResourceRequest original, Uri url) {
            this.original = original;
            this.url = url;
        }

        @Override
        public Uri getUrl() {
            return url;
        }

        @Override
        public boolean isForMainFrame() {
            return original.isForMainFrame();
        }

        @Override
        public boolean isRedirect() {
            return original.isRedirect();
        }

        @Override
        public boolean hasGesture() {
            return original.hasGesture();
        }

        @Override
        public String getMethod() {
            return original.getMethod();
        }

        @Override
        public Map<String, String> getRequestHeaders() {
            return original.getRequestHeaders();
        }
    }
}
