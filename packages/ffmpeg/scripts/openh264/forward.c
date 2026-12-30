#include <dlfcn.h>
#include <pthread.h>
#include <stdlib.h>
#include <wels/codec_api.h>

static pthread_once_t load_once = PTHREAD_ONCE_INIT;
static int (*create_encoder)(ISVCEncoder **);
static void (*destroy_encoder)(ISVCEncoder *);

/* Only Studio's verified per-process path can activate the optional encoder.
 * There is no loader dependency, so every other tool works without the library. */
static void load_encoder(void)
{
    const char *path = getenv("SANAA_OPENH264_LIBRARY");
    if (!path || path[0] != '/')
        return;

    void *library = dlopen(path, RTLD_NOW | RTLD_LOCAL);
    if (!library)
        return;

    destroy_encoder = dlsym(library, "WelsDestroySVCEncoder");
    create_encoder = dlsym(library, "WelsCreateSVCEncoder");
    if (!destroy_encoder || !create_encoder) {
        create_encoder = NULL;
        dlclose(library);
    }
}

int WelsCreateSVCEncoder(ISVCEncoder **encoder)
{
    pthread_once(&load_once, load_encoder);
    if (!create_encoder) {
        *encoder = NULL;
        return 1;
    }
    return create_encoder(encoder);
}

void WelsDestroySVCEncoder(ISVCEncoder *encoder)
{
    destroy_encoder(encoder);
}

/* Configure links this ABI query when it checks the pinned headers. */
OpenH264Version WelsGetCodecVersion(void)
{
    return (OpenH264Version){0};
}
