package xyz.etworks.thistledown;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Connected again after a restart or an update, if the person wants it to stay on. */
public final class Boot extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { if (Home.stay(c) && new java.io.File(c.getFilesDir(), "thistledown").exists()) Stay.look(c); }
}
