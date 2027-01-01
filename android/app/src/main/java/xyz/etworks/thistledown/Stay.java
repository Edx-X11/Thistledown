package xyz.etworks.thistledown;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.IBinder;

/** Keeps Thistledown connected with the window shut, and a call going. Android wants a notice showing while it does. */
public final class Stay extends Service {
    private static final String OFF = "off";

    /** Starts, changes or stops it, whichever fits. */
    static void look(Context c) {
        Intent i = new Intent(c, Stay.class);
        try { if (Home.stay(c) || Home.calling) c.startForegroundService(i); else c.stopService(i); } catch (Exception e) { android.util.Log.w("Thistledown", "Staying on: " + e.getMessage()); }
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && OFF.equals(i.getAction())) Home.prefs(this).edit().putBoolean("stay", false).apply();
        boolean call = Home.calling, mic = call && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        Notes.channels(this);
        Notification.Builder n = new Notification.Builder(this, "stay").setSmallIcon(R.drawable.note).setColor(0xffc46b78).setOngoing(true).setContentTitle(call ? "In a call" : "Thistledown is on").setContentText(call ? "Tap to go back to it" : "Messages and calls reach you").setContentIntent(Notes.open(this, 0));
        if (!call) n.addAction(new Notification.Action.Builder((Icon) null, "Turn off", PendingIntent.getService(this, 1, new Intent(this, Stay.class).setAction(OFF), PendingIntent.FLAG_IMMUTABLE)).build());
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, n.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING | (mic ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0));
            else if (Build.VERSION.SDK_INT >= 30) startForeground(1, n.build(), mic ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0);
            else startForeground(1, n.build());
        } catch (Exception e) { // the microphone can only be added with the window open
            android.util.Log.w("Thistledown", "Staying on: " + e.getMessage());
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, n.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING); else startForeground(1, n.build());
        }
        if (!Home.stay(this) && !call) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); if (Home.act == null) Home.close(); return START_NOT_STICKY; }
        Home.open(this); // after a restart of the phone, or when Android had to stop us, there's no page yet
        return START_STICKY;
    }

    @Override public IBinder onBind(Intent i) { return null; }
}
