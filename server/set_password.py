#!/usr/bin/env python3
"""
Define ou altera a senha administrativa do Modo Edição da DevLv.
Uso:
  python3 /opt/devlv-api/set_password.py              # modo interativo (prompt seguro)
  DEVLV_NEW_PASSWORD="..." python3 /opt/devlv-api/set_password.py
"""

from __future__ import annotations

import getpass
import os
import sys

from api import AUTH_FILE, DATA_DIR, load_auth, save_auth


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    password = os.environ.get("DEVLV_NEW_PASSWORD", "")
    if not password:
        pw1 = getpass.getpass("Nova senha do Modo Edição (mín. 6 caracteres): ")
        pw2 = getpass.getpass("Confirme a nova senha: ")
        if pw1 != pw2:
            print("Erro: as senhas não conferem.", file=sys.stderr)
            sys.exit(1)
        password = pw1

    if len(password) < 6 or len(password) > 128:
        print("Erro: a senha deve ter entre 6 e 128 caracteres.", file=sys.stderr)
        sys.exit(1)

    existing = load_auth()
    prev_version = int(existing.get("version", 0)) if existing else 0
    save_auth(password, previous_version=prev_version)
    print(f"Senha atualizada com sucesso em {AUTH_FILE} (sessões anteriores invalidadas).")


if __name__ == "__main__":
    main()
