package xyz.etworks.thistledown;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import java.util.Arrays;

final class Notes {
    static void channels(Context c) {
        NotificationChannel stay = new NotificationChannel("stay", "Staying connected", NotificationManager.IMPORTANCE_LOW), calls = new NotificationChannel("call", "Calls", NotificationManager.IMPORTANCE_HIGH);
        stay.setShowBadge(false);
        calls.setVibrationPattern(new long[] { 0, 600, 400, 600, 400, 600 });
        calls.enableVibration(true);
        c.getSystemService(NotificationManager.class).createNotificationChannels(Arrays.asList(new NotificationChannel("message", "Messages", NotificationManager.IMPORTANCE_HIGH), calls, stay));
    }

    /** Opens the window, and tells the page which notice was tapped. */
    static PendingIntent open(Context c, int id) { return PendingIntent.getActivity(c, id, new Intent(c, MainActivity.class).putExtra("go", id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }

    static void show(Context c, int id, String title, String text, String kind) {
        channels(c);
        boolean call = "call".equals(kind);
        Notification.Builder n = new Notification.Builder(c, call ? "call" : "message").setSmallIcon(R.drawable.note).setColor(0xffc46b78).setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(open(c, id)).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).setCategory(call ? Notification.CATEGORY_CALL : Notification.CATEGORY_MESSAGE);
        if (call) n.setTimeoutAfter(45000); else n.setGroup("messages");
        c.getSystemService(NotificationManager.class).notify(100 + id, n.build());
    }
}
