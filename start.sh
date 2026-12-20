#!/bin/sh
# An image for hosting is built for the stand-in domain base-domain.invalid; the real one comes from BASE_DOMAIN when the container starts.
set -eu
files=$(grep -rl 'base-domain\.invalid' /www || true)
if [ -n "$files" ]; then
  case ${BASE_DOMAIN:-} in
    '' | *[!a-z0-9.-]*) echo "start: BASE_DOMAIN must be a domain in lower case, like sim.example.org" >&2; exit 1 ;;
  esac
  printf '%s\n' "$files" | xargs sed -i "s/base-domain\.invalid/$BASE_DOMAIN/g"
fi
exec busybox-extras httpd -f -p 5174 -h /www -c /etc/httpd.conf
