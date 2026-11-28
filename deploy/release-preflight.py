"""Reserve audio preparation space before staging or publishing installers."""
import argparse
import json
import shutil

MIB = 1024 ** 2


def check_storage(free_bytes, incoming_bytes=0, scratch_bytes=0, reserve_mb=1152):
    if min(free_bytes, incoming_bytes, scratch_bytes) < 0 or reserve_mb < 1152:
        raise ValueError('Invalid release storage budget')
    required = incoming_bytes + scratch_bytes + reserve_mb * MIB
    return {'ok': free_bytes >= required, 'freeBytes': free_bytes,
            'requiredBytes': required, 'audioReserveBytes': reserve_mb * MIB,
            'incomingBytes': incoming_bytes, 'scratchBytes': scratch_bytes}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--path', default='/var/lib/lull-relay')
    parser.add_argument('--incoming-bytes', type=int, default=0)
    parser.add_argument('--scratch-bytes', type=int, default=0)
    args = parser.parse_args()
    result = check_storage(shutil.disk_usage(args.path).free,
                           args.incoming_bytes, args.scratch_bytes)
    print(json.dumps(result), flush=True)
    raise SystemExit(0 if result['ok'] else 1)
