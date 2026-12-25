"""Convert a KSL-HC PyTorch checkpoint (.pth) into the NumPy runtime's .npz.

Needs torch (dev machine only: ``pip install -r requirements-torch.txt``).
The .npz holds the inference ``state_dict`` arrays (no optimizer state) plus a
``__meta__`` JSON string: architecture, config, labels and training metadata.
It loads with ``allow_pickle=False``.

    python scripts/export_sign_word_model.py <checkpoint.pth> <out.npz>
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

META_KEY = "__meta__"
FORMAT_VERSION = 1


def export_checkpoint(checkpoint_path: Path, out_path: Path) -> dict:
    import torch

    from .torch_network import build_network

    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    config = dict(checkpoint["architecture_config"])
    labels = {int(k): str(v) for k, v in checkpoint["class_id_to_name"].items()}
    if set(labels) != set(range(len(labels))):
        raise ValueError("Checkpoint class IDs must be consecutive from 0")
    # Validates the config and the state_dict exactly as the PyTorch runtime would.
    network = build_network(config, len(labels))
    network.load_state_dict(checkpoint["model_state_dict"], strict=True)

    meta = {
        "format_version": FORMAT_VERSION,
        "architecture": network.architecture,
        "config": config,
        "labels": [labels[i] for i in range(len(labels))],
        "source": checkpoint_path.name,
        "epoch": checkpoint.get("epoch"),
        "validation_metric_name": checkpoint.get("validation_metric_name"),
        "validation_metric_value": checkpoint.get("validation_metric_value"),
    }
    arrays = {k: v.detach().cpu().numpy().astype(np.float32) for k, v in network.state_dict().items()}
    out_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez(out_path, **arrays, **{META_KEY: np.array(json.dumps(meta, ensure_ascii=False))})
    return meta
