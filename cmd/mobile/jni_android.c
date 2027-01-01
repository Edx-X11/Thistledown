// What Java calls. (Core.java)
#include <jni.h>
#include <string.h>
#include "_cgo_export.h"

JNIEXPORT jstring JNICALL Java_xyz_etworks_thistledown_Core_start(JNIEnv *e, jclass c, jstring dir, jstring key) {
	const char *d = (*e)->GetStringUTFChars(e, dir, 0), *k = (*e)->GetStringUTFChars(e, key, 0);
	char *r = TDStart((char *)d, (char *)k);
	(*e)->ReleaseStringUTFChars(e, dir, d);
	(*e)->ReleaseStringUTFChars(e, key, k);
	// Java's own "UTF-8" isn't quite UTF-8, so go through bytes
	jsize n = (jsize)strlen(r);
	jbyteArray b = (*e)->NewByteArray(e, n);
	(*e)->SetByteArrayRegion(e, b, 0, n, (jbyte *)r);
	TDFree(r);
	jclass s = (*e)->FindClass(e, "java/lang/String");
	return (*e)->NewObject(e, s, (*e)->GetMethodID(e, s, "<init>", "([BLjava/lang/String;)V"), b, (*e)->NewStringUTF(e, "UTF-8"));
}
JNIEXPORT void JNICALL Java_xyz_etworks_thistledown_Core_link(JNIEnv *e, jclass c, jstring link) {
	const char *l = (*e)->GetStringUTFChars(e, link, 0);
	TDLink((char *)l);
	(*e)->ReleaseStringUTFChars(e, link, l);
}
