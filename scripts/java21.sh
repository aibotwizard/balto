#!/usr/bin/env bash
# Sourced by the test scripts. The Firebase emulators need Java 21 or later.
# Sets BALTO_EMULATORS=yes when one is available, also from .tools/jdk (not in git).
BALTO_EMULATORS=no
java_major() { "$1" -version 2>&1 | sed -n 's/.*version "\([0-9]*\).*/\1/p' | head -1; }
# On macOS /usr/bin/java is a stub: as JAVA_HOME=/usr it made the emulator's own Java check hang.
# The real JDK from java_home is therefore tried before whatever java is on the PATH.
for candidate in "${JAVA_HOME:+$JAVA_HOME/bin/java}" "$( (/usr/libexec/java_home -v 21+ 2>/dev/null || true) | sed 's|$|/bin/java|')" "$(ls -d "$(dirname "${BASH_SOURCE[0]}")"/../.tools/*/Contents/Home/bin/java 2>/dev/null | head -1)" "$(command -v java || true)"; do
  if [ "$candidate" = /usr/bin/java ] && [ -x /usr/libexec/java_home ]; then continue; fi
  if [ -n "$candidate" ] && [ -x "$candidate" ] && [ "$(java_major "$candidate")" -ge 21 ] 2>/dev/null; then
    export JAVA_HOME="$(cd "$(dirname "$candidate")/.." && pwd)"
    export PATH="$JAVA_HOME/bin:$PATH"
    BALTO_EMULATORS=yes
    break
  fi
done
