# Puts "include <snippet>;" into every server block of a file that names the host (ADR 0355), once:
# after its server_name line, and only in blocks without a maintenance snippet yet (this one, the
# API's before ADR 0355, or the console's or the website's). The file is read twice:
#   awk -v host=portal.example.com -v inc=/etc/nginx/academy-maintenance/web.conf -f include.awk f f
# The console and the website keep exact copies (their deploy/maintenance/; the copy guard, portal ADR 0568).
function bare(s) { gsub(/'[^']*'|"[^"]*"/, "", s); sub(/#.*/, "", s); return s }
function names(s,   n, i, f) { n = split(bare(s), f, /[[:space:];]+/); for (i = 2; i <= n; i++) if (f[i] == host) return 1; return 0 }
FNR == 1 { pass++; depth = 0; block = 0 }
{
  s = bare($0)
  if (depth == 0 && s ~ /(^|[[:space:]])server[[:space:]]*\{/) block++
  if (pass == 1 && depth > 0 && s ~ /^[[:space:]]*include[[:space:]]/ && (s ~ /academy-maintenance\// || index(s, inc))) has[block] = 1
  if (pass == 2) {
    print
    if (depth > 0 && !(block in has) && !(block in done) && s ~ /^[[:space:]]*server_name[[:space:]]/ && names(s)) {
      match($0, /^[[:space:]]*/)
      print substr($0, 1, RLENGTH) "include " inc ";"
      done[block] = 1
    }
  }
  depth += gsub(/\{/, "{", s) - gsub(/\}/, "}", s)
}
