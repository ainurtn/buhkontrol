#!/usr/bin/env bash
# Хук Claude Code PreToolUse (Bash и ExitWorktree): не даёт удалить рабочую копию git,
# где есть незакоммиченная или незапушенная работа. Блокировка: код выхода 2 и причина в stderr.
# Что считается работой, которую можно потерять:
#   1) изменённые или новые (untracked) файлы;  2) коммиты, которых нет ни в одной удалённой ветке;
#   3) записи в git stash.
# Что ловим: git worktree remove, rm / rmdir / Remove-Item для папки, которая сама рабочая копия
# или содержит рабочие копии (до 2 уровней вниз, например .claude/worktrees/*), и ExitWorktree с action=remove.
set -uo pipefail
input="$(cat)"
py="$(command -v python3 || command -v python || true)"
[ -n "$py" ] || { echo "guard-worktree: нет python3, хук не может проверить команду" >&2; exit 2; }

parsed="$(printf '%s' "$input" | "$py" -c '
import json,sys,shlex,os
d=json.load(sys.stdin); ti=d.get("tool_input") or {}; cwd=d.get("cwd") or os.getcwd()
tool=d.get("tool_name","")
out=[]
cur=cwd
def absp(a):
    a=os.path.expanduser(a)
    return os.path.normpath(a if os.path.isabs(a) else os.path.join(cur,a))
if tool=="ExitWorktree":
    if ti.get("action")=="remove": out.append(cwd)
elif tool=="Bash":
    cmd=ti.get("command","")
    import re
    for part in re.split(r"&&|\|\||;|\n|\|", cmd):
        try: tok=shlex.split(part)
        except ValueError: tok=part.split()
        while tok and (tok[0] in ("sudo","command","env") or "=" in tok[0] and not tok[0].startswith("-")): tok=tok[1:]
        if not tok: continue
        if tok[0]=="cd" and len(tok)>1:
            cur=absp(tok[1]); continue
        if tok[0]=="git" and "worktree" in tok:
            i=tok.index("worktree")
            if i+1<len(tok) and tok[i+1]=="remove":
                args=[a for a in tok[i+2:] if not a.startswith("-")]
                out+=[absp(a) for a in args]
        elif tok[0] in ("rm","rmdir","unlink") or tok[0].lower() in ("remove-item","ri","del"):
            flags="".join(a for a in tok[1:] if a.startswith("-"))
            if tok[0]=="rm" and not re.search(r"[rR]|recursive",flags): continue
            out+=[absp(a) for a in tok[1:] if not a.startswith("-")]
print(cwd)
for p in out: print(p)
')"
cwd="$(printf '%s\n' "$parsed" | head -n1)"
mapfile -t targets < <(printf '%s\n' "$parsed" | tail -n +2)
[ "${#targets[@]}" -gt 0 ] || exit 0

problems=""
check_tree() { # $1 — корень рабочей копии
  local t="$1" why="" n
  n="$(git -C "$t" status --porcelain 2>/dev/null | wc -l)"
  [ "$n" -gt 0 ] && why="$why  • незакоммиченных изменений и новых файлов: $n\n"
  n="$(git -C "$t" rev-list HEAD --not --remotes 2>/dev/null | wc -l)"
  [ "$n" -gt 0 ] && why="$why  • коммитов, которых нет ни в одной удалённой ветке (не запушено): $n\n"
  n="$(git -C "$t" stash list 2>/dev/null | wc -l)"
  [ "$n" -gt 0 ] && why="$why  • записей в git stash: $n\n"
  [ -n "$why" ] && problems="$problems$t:\n$why"
}
for raw in "${targets[@]}"; do
  p="$raw"; case "$p" in /*) ;; *) p="$cwd/$p";; esac
  p="$(cd "$p" 2>/dev/null && pwd -P || printf '%s' "$p")"
  [ -d "$p" ] || continue
  trees=()
  [ -e "$p/.git" ] && trees+=("$p")
  while IFS= read -r g; do trees+=("$(dirname "$g")"); done < <(find "$p" -mindepth 2 -maxdepth 3 -name .git -not -path '*/node_modules/*' 2>/dev/null)
  for t in "${trees[@]}"; do check_tree "$t"; done
done
if [ -n "$problems" ]; then
  {
    echo "⛔ Удаление остановлено хуком guard-worktree-delete: в рабочей копии есть работа, которую нельзя потерять."
    printf '%b' "$problems"
    echo "Что сделать: закоммитьте и запушьте (git add <файлы>; git commit; git push) или явно решите отказаться от работы (это делает человек, не хук)."
  } >&2
  exit 2
fi
exit 0
