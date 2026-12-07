# Puts "include <snippet>;" into every server block of a file that names the API's host, once, after its
# server_name line, and only in blocks that don't include the snippet yet (the snippet holds the API's
# /readyz location with the addresses that may ask for it, ADR 0337). The file is read twice:
#   awk -v host=api.example.com -v inc=/etc/nginx/academy-readyz/api.conf -f readyz-include.awk f f
# Same walk through the file as maintenance/include.awk, which it is a copy of.
function bare(s) { gsub(/'[^']*'|"[^"]*"/, "", s); sub(/#.*/, "", s); return s }
function names(s,   n, i, f) { n = split(bare(s), f, /[[:space:];]+/); for (i = 2; i <= n; i++) if (f[i] == host) return 1; return 0 }
FNR == 1 { pass++; depth = 0; block = 0 }
{
  s = bare($0)
  if (depth == 0 && s ~ /(^|[[:space:]])server[[:space:]]*\{/) block++
  if (pass == 1 && depth > 0 && s ~ /^[[:space:]]*include[[:space:]]/ && index(s, inc)) has[block] = 1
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
