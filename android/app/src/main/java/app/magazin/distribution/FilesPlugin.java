package app.magazin.distribution;

import android.content.Intent;
import android.net.Uri;

import androidx.core.content.FileProvider;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Hands a generated file (a CSV export, the import template) to Android's
 * share sheet: save to Files or Drive, email it, send it on WhatsApp. The
 * WebView ignores browser downloads, so exports need this in the app.
 */
@CapacitorPlugin(name = "MagazinFiles")
public class FilesPlugin extends Plugin {
    @PluginMethod
    public void share(PluginCall call) {
        String text = call.getString("text");
        String name = call.getString("name", "export.csv").replaceAll("[^A-Za-z0-9._-]", "_");
        String mime = call.getString("mime", "text/csv");
        if (text == null) {
            call.reject("text is required");
            return;
        }
        try {
            File dir = new File(getContext().getCacheDir(), "exports");
            dir.mkdirs();
            File file = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(mime)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .putExtra(Intent.EXTRA_SUBJECT, name)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send, name));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not share the file", e);
        }
    }
}
