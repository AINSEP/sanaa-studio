#define _GNU_SOURCE
#include <arpa/inet.h>
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/capability.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/statvfs.h>
#include <sys/syscall.h>
#include <unistd.h>

static void privileges(void) {
    struct __user_cap_header_struct header = { .version = _LINUX_CAPABILITY_VERSION_3 };
    struct __user_cap_data_struct sets[2];
    assert(syscall(SYS_capget, &header, sets) == 0);
    for (int i = 0; i < 2; ++i)
        assert(!sets[i].effective && !sets[i].permitted && !sets[i].inheritable);
    for (int cap = 0; cap <= CAP_LAST_CAP; ++cap) {
        assert(prctl(PR_CAPBSET_READ, cap, 0L, 0L, 0L) == 0);
        assert(prctl(PR_CAP_AMBIENT, PR_CAP_AMBIENT_IS_SET, cap, 0L, 0L) == 0);
    }
    assert(prctl(PR_GET_NO_NEW_PRIVS, 0L, 0L, 0L, 0L) == 1);
    assert(open("/unexpected", O_CREAT | O_WRONLY, 0600) == -1 && errno == EROFS);
}

static void network(int port) {
    struct sockaddr_in endpoint = {
        .sin_family = AF_INET, .sin_port = htons(port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)
    };
    int sock = socket(AF_INET, SOCK_STREAM, 0);
    if (sock >= 0) {
        assert(connect(sock, (struct sockaddr *)&endpoint, sizeof endpoint) == -1 && errno == EPERM);
        close(sock);
    } else {
        assert(errno == EPERM);
    }
}

static void sealed(const char *path) {
    struct statvfs info;
    assert(statvfs(path, &info) == 0 && (info.f_flag & ST_NOEXEC));
}

static void execution(const char *self) {
    char *args[] = { "/bin/sh", "-c", "exit 42", NULL };
    assert(execve(args[0], args, environ) == -1 && errno == ENOSYS);
    int source = open(self, O_RDONLY);
    int copy = open("copy", O_CREAT | O_EXCL | O_WRONLY, 0700);
    assert(source >= 0 && copy >= 0);
    char buffer[4096];
    ssize_t n;
    while ((n = read(source, buffer, sizeof buffer)) > 0) assert(write(copy, buffer, n) == n);
    assert(n == 0 && close(copy) == 0);
    assert(execve("./copy", args, environ) == -1 && errno == ENOSYS);
    char *loader[] = { "/lib64/ld-linux-x86-64.so.2", "./copy", NULL };
    assert(access(loader[0], X_OK) == 0);
    assert(execve(loader[0], loader, environ) == -1 && errno == ENOSYS);
    assert(memfd_create("copy", 0) == -1 && errno == EPERM);
    assert(syscall(SYS_execveat, source, "", args, environ, AT_EMPTY_PATH) == -1 && errno == EPERM);
    assert(mmap(NULL, 4096, PROT_WRITE | PROT_EXEC, MAP_PRIVATE, source, 0) == MAP_FAILED && errno == EPERM);
    close(source);
    int staged = open("copy", O_RDONLY);
    assert(staged >= 0);
    assert(mmap(NULL, 4096, PROT_READ | PROT_EXEC, MAP_PRIVATE, staged, 0) == MAP_FAILED && errno == EPERM);
    close(staged);
}

static void memory(void) {
    int flags = MAP_PRIVATE | MAP_ANONYMOUS;
    assert(mmap(NULL, 4096, PROT_EXEC, flags, -1, 0) == MAP_FAILED && errno == EPERM);
    void *data = mmap(NULL, 4096, PROT_WRITE, flags, -1, 0);
    assert(data != MAP_FAILED);
    assert(mprotect(data, 4096, PROT_READ | PROT_EXEC) == -1 && errno == EPERM);
    assert(munmap(data, 4096) == 0);
    assert(syscall(SYS_userfaultfd, 0) == -1 && errno == EPERM);
    assert(syscall(SYS_ptrace, 0, 0, 0, 0) == -1 && errno == EPERM);
    assert(syscall(SYS_io_uring_setup, 1, NULL) == -1 && errno == EPERM);
    assert(syscall(SYS_io_uring_enter, -1, 0, 0, 0, NULL, 0) == -1 && errno == EPERM);
    assert(syscall(SYS_io_uring_register, -1, 0, NULL, 0) == -1 && errno == EPERM);
}

static void lock_output(const char *mode) {
    int lock = open("lock", O_CREAT | O_RDWR, 0600);
    assert(lock >= 0 && flock(lock, LOCK_EX | LOCK_NB) == 0);
    if (!strcmp(mode, "hold")) {
        signal(SIGTERM, SIG_IGN);
        puts("locked");
        fflush(stdout);
        for (;;) pause();
    }
    assert(!strcmp(mode, "reclaim"));
    puts("released");
}

int main(int argc, char **argv) {
    privileges();
    if (argc == 2 && !strcmp(argv[1], "--version")) {
        puts("fixture 1.0.0");
        return 0;
    }
    assert(argc >= 3 && chdir(argv[2]) == 0);
    sealed(".");
    if (argc == 3) {
        lock_output(argv[1]);
        return 0;
    }
    assert(argc == 7);
    sealed(argv[3]);
    assert(open(argv[4], O_WRONLY | O_TRUNC) == -1 && errno == EROFS);
    assert(open(argv[5], O_RDONLY) == -1 && errno == ENOENT);
    assert(open(argv[5], O_WRONLY | O_TRUNC) == -1 && errno == ENOENT);
    assert(symlink(argv[5], "escape") == 0);
    assert(open("escape", O_RDONLY) == -1 && errno == ENOENT);
    assert(open("escape", O_WRONLY | O_TRUNC) == -1 && errno == ENOENT);
    network(atoi(argv[6]));
    execution(argv[0]);
    memory();
    int file = open("result", O_CREAT | O_EXCL | O_WRONLY, 0600);
    assert(file >= 0 && write(file, "permitted", 9) == 9 && close(file) == 0);
    puts("confined");
    return 0;
}
