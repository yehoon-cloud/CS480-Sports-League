#!/bin/bash

set -e

cd "$(dirname "$0")"

# creates a virtual environment if one does not exist
if [ ! -d ".venv" ]; then
   python3 -m venv .venv
fi

# activates the virtual environment
source .venv/bin/activate

# installs the required Python dependency
pip install PyMySQL

# starts the application server
python server.py