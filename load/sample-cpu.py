#!/usr/bin/env python3
"""Every 250 ms: CPU time of the API and worker processes and CPU use and throttling of the Postgres
container (cgroup v1 or v2). Usage: sample-cpu.py <out.csv> <api_pid> <worker_pid> <postgres_container_id>
Columns: epoch_ms, api_ticks, worker_ticks, pg_cpu_ns, pg_nr_throttled, pg_throttled_ns"""
import glob, sys, time

out, api, worker, cid = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]

def ticks(pid):
    try:
        f = open(f'/proc/{pid}/stat').read().rsplit(')', 1)[1].split()
        return int(f[11]) + int(f[12])
    except Exception:
        return 0

def read(path):
    try:
        return open(path).read()
    except Exception:
        return ''

v2 = glob.glob(f'/sys/fs/cgroup/system.slice/docker-{cid}.scope') or glob.glob(f'/sys/fs/cgroup/docker/{cid}')
v1 = glob.glob(f'/sys/fs/cgroup/cpu/docker/{cid}')

def pg():
    if v1:
        st = dict(l.split() for l in read(v1[0] + '/cpu.stat').splitlines() if l)
        usage = read(glob.glob(f'/sys/fs/cgroup/cpuacct/docker/{cid}/cpuacct.usage')[0]).strip() if glob.glob(f'/sys/fs/cgroup/cpuacct/docker/{cid}/cpuacct.usage') else read(v1[0] + '/cpuacct.usage').strip()
        return f"{usage},{st.get('nr_throttled', 0)},{st.get('throttled_time', 0)}"
    if v2:
        st = dict(l.split() for l in read(v2[0] + '/cpu.stat').splitlines() if l)
        return f"{int(st.get('usage_usec', 0)) * 1000},{st.get('nr_throttled', 0)},{int(st.get('throttled_usec', 0)) * 1000}"
    return '0,0,0'

with open(out, 'a', buffering=1) as f:
    while True:
        f.write(f"{int(time.time() * 1000)},{ticks(api)},{ticks(worker)},{pg()}\n")
        time.sleep(0.25)
