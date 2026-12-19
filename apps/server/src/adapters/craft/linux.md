# Linux Craft confinement

The server build compiles `lockdown.c` and the Linux desktop payload copies the resulting executable beside the server. When running from source, run `node development/scripts/craft-launcher.mjs` from the repository root first. Missing or incompatible components cause an unavailable refusal.

## Requirements

- Linux x86-64 with user, mount, PID, IPC, UTS and network namespaces, seccomp user notification with CONTINUE, and recursive mount_setattr (Linux 5.12 or newer). Linux UAPI headers use GPL-2.0 WITH Linux-syscall-note. The launcher calls the kernel directly. Node has no API for these operations.
- External non-setuid `/usr/bin/bwrap` (Bubblewrap, LGPL-2.1-or-later). The launcher links only the system C runtime on Ubuntu (dynamic glibc, LGPL-2.1-or-later). No libseccomp or new npm packages. CI uses the system C compiler (GCC, GPL-3.0-or-later with the GCC Runtime Library Exception for runtime components) and binutils (GPL-3.0-or-later) as build tools.
- The tested target layout is Ubuntu 24.04 with the x86-64 glibc loader and multiarch library directories. Other layouts can fail closed. AppArmor is an Ubuntu runner facility, configured with the system apparmor_parser tool (GPL-2.0).

## Ubuntu runner

Leave `kernel.apparmor_restrict_unprivileged_userns=1` in place. On the disposable runner load this profile with `sudo apparmor_parser -r` on standard input. The profile grants the user namespace exception to the root-owned Bubblewrap binary only. Do not change the global sysctl. The craft-linux job in Studio gates includes the exact command.

```
abi <abi/4.0>,
include <tunables/global>
profile bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
}
```

## Trust and limits

Sanaa owns the install and staging trees. Host processes running as the same user can race path resolution and mount setup. Treat the selected native engine, its interpreter, system libraries and launcher as trusted at startup. Overrides expose only the resolved program file. A managed install exposes its complete version directory read-only for sibling resources. No host home, procfs, shell, writable system temporary directory or device tree is mounted.

Bubblewrap retains SYS_ADMIN and SETPCAP inside the new user namespace only through trusted setup. The launcher seals the writable mounts, drops all capability sets, enables no-new-privileges and installs the filter before forking a short-lived listener. The original single-threaded task performs the only permitted execve. Its listener accepts only that task, never inspects tracee memory, and never answers a second request. CLOEXEC closes the pipe on success. A failed exec writes a byte and exits. Death also closes the pipe and cannot authorize a replacement launch. PID namespace teardown owns descendants.

W^X is always enabled. A review of Cargo.lock at the 13 pinned upstream tags found no Wasmtime, Cranelift, V8, LLVM or Wasmer JIT dependencies. Some include wasmi or Boa interpreters. Dependency review cannot rule out native runtime code generation. Jobs requiring it can fail. Read-only executable file mappings are necessary for the dynamic loader. This syscall filter cannot prevent reuse of existing executable code or kernel vulnerabilities. Resource guards sample usage and are not hard quotas.
