package one.lifeportal.app;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Predicate;

/**
 * LP-130: which file of the bundled web app answers an address. A copy of
 * apps/web/src/lib/native-routes.ts (the reference, with its test): change both together.
 */
final class BundleRoutes {

    private BundleRoutes() {}

    static String resolve(String path, Predicate<String> exists) {
        String clean = path == null ? "" : path;
        int cut = indexOfAny(clean, '?', '#');
        if (cut >= 0) clean = clean.substring(0, cut);
        if (clean.length() > 1 && clean.endsWith("/")) clean = clean.substring(0, clean.length() - 1);
        if (clean.isEmpty() || clean.equals("/")) return "/index.html";
        String direct = firstExisting(clean, exists);
        if (direct != null) return direct;

        List<String> segments = new ArrayList<>(Arrays.asList(clean.split("/", -1)));
        if (segments.size() > 1 && segments.get(1).startsWith("@") && segments.get(1).length() > 1) {
            String name = segments.get(1).substring(1);
            segments.set(1, "u");
            segments.add(2, name);
        }
        String aliased = String.join("/", segments);
        if (!aliased.equals(clean)) {
            String found = firstExisting(aliased, exists);
            if (found != null) return found;
        }
        for (int index = 1; index < segments.size(); index++) {
            String segment = segments.get(index);
            String kept = "";
            if (index == segments.size() - 1) {
                if (segment.endsWith(".txt")) kept = ".txt";
                else if (segment.endsWith(".html")) kept = ".html";
            }
            List<String> candidate = new ArrayList<>(segments);
            candidate.set(index, "_" + kept);
            String found = firstExisting(String.join("/", candidate), exists);
            if (found != null) return found;
        }
        return "/index.html";
    }

    private static String firstExisting(String path, Predicate<String> exists) {
        String name = path.substring(path.lastIndexOf('/') + 1);
        String[] candidates = name.contains(".") ? new String[] { path } : new String[] { path + ".html", path + "/index.html" };
        for (String candidate : candidates) {
            if (exists.test(candidate)) return candidate;
        }
        return null;
    }

    private static int indexOfAny(String text, char a, char b) {
        int first = text.indexOf(a);
        int second = text.indexOf(b);
        if (first < 0) return second;
        if (second < 0) return first;
        return Math.min(first, second);
    }
}
