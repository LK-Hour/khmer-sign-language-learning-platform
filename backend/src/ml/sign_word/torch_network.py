"""The three KSL-HC PyTorch architectures, copied from their realtime scripts.

The checkpoint's ``architecture_config`` says which one it is:

* ``projection_size`` present -> :class:`SignDeepLSTM` (education ``lstm_deep.pth``)
* ``rnn_dropout`` + bidirectional -> :class:`SignBiGRU` (education ``bigru.pth``)
* otherwise -> :class:`SignLSTM` (healthcare ``best_model.pth``)

Every model takes ``(batch, T, 351)`` plus the true lengths (sequences are packed,
so padding never reaches the RNN) and returns class logits.
"""

from __future__ import annotations

from typing import Any

import torch
from torch import nn
from torch.nn.utils.rnn import pack_padded_sequence, pad_packed_sequence

from .features import FEATURES_PER_FRAME


def _pack(features: torch.Tensor, lengths: torch.Tensor):
    return pack_padded_sequence(features, lengths.cpu(), batch_first=True, enforce_sorted=False)


class SignLSTM(nn.Module):
    """2-layer unidirectional LSTM; the last layer's final valid hidden state -> linear."""

    architecture = "lstm"

    def __init__(self, config: dict[str, Any], num_classes: int) -> None:
        super().__init__()
        self.lstm = nn.LSTM(
            input_size=config["input_size"], hidden_size=config["hidden_size"],
            num_layers=config["num_layers"], dropout=config["lstm_dropout"],
            bidirectional=False, batch_first=True,
        )
        self.classifier_dropout = nn.Dropout(config["classifier_dropout"])
        self.classifier = nn.Linear(config["hidden_size"], num_classes)

    def forward(self, features: torch.Tensor, lengths: torch.Tensor) -> torch.Tensor:
        _, (hidden_states, _) = self.lstm(_pack(features, lengths))
        return self.classifier(self.classifier_dropout(hidden_states[-1]))


class SignDeepLSTM(nn.Module):
    """Linear projection -> 3-layer LSTM -> [last state ; attention-pooled outputs] -> MLP."""

    architecture = "deep_lstm"

    def __init__(self, config: dict[str, Any], num_classes: int) -> None:
        super().__init__()
        hidden = config["hidden_size"]
        self.input_layer = nn.Sequential(
            nn.Linear(config["input_size"], config["projection_size"]),
            nn.LayerNorm(config["projection_size"]), nn.ReLU(), nn.Dropout(0.2),
        )
        self.lstm = nn.LSTM(config["projection_size"], hidden, num_layers=config["num_layers"],
                            dropout=config["lstm_dropout"], batch_first=True)
        self.attention = nn.Linear(hidden, 1)
        self.head = nn.Sequential(nn.Linear(hidden * 2, config["head_size"]), nn.ReLU())
        self.classifier_dropout = nn.Dropout(config["classifier_dropout"])
        self.classifier = nn.Linear(config["head_size"], num_classes)

    def forward(self, features: torch.Tensor, lengths: torch.Tensor) -> torch.Tensor:
        packed_out, (hidden_states, _) = self.lstm(_pack(self.input_layer(features), lengths))
        out, _ = pad_packed_sequence(packed_out, batch_first=True)
        steps = torch.arange(out.size(1), device=out.device)[None, :]
        mask = steps < lengths.to(out.device)[:, None]
        scores = self.attention(out).squeeze(-1).masked_fill(~mask, float("-inf"))
        weights = torch.softmax(scores, dim=1).unsqueeze(-1)
        attended = (weights * out).sum(dim=1)
        combined = torch.cat((hidden_states[-1], attended), dim=1)
        return self.classifier(self.classifier_dropout(self.head(combined)))


class SignBiGRU(nn.Module):
    """2-layer bidirectional GRU; [forward ; backward] final states -> linear."""

    architecture = "bigru"

    def __init__(self, config: dict[str, Any], num_classes: int) -> None:
        super().__init__()
        self.gru = nn.GRU(
            input_size=config["input_size"], hidden_size=config["hidden_size"],
            num_layers=config["num_layers"], dropout=config["rnn_dropout"],
            bidirectional=True, batch_first=True,
        )
        self.classifier_dropout = nn.Dropout(config["classifier_dropout"])
        self.classifier = nn.Linear(config["hidden_size"] * 2, num_classes)

    def forward(self, features: torch.Tensor, lengths: torch.Tensor) -> torch.Tensor:
        _, hidden_states = self.gru(_pack(features, lengths))
        final_state = torch.cat((hidden_states[-2], hidden_states[-1]), dim=1)
        return self.classifier(self.classifier_dropout(final_state))


def build_network(config: dict[str, Any], num_classes: int) -> nn.Module:
    if config.get("input_size") != FEATURES_PER_FRAME:
        raise ValueError(f"Checkpoint input_size must be {FEATURES_PER_FRAME}, got {config.get('input_size')}")
    if "projection_size" in config:
        return SignDeepLSTM(config, num_classes)
    if config.get("bidirectional") and "rnn_dropout" in config:
        return SignBiGRU(config, num_classes)
    if not config.get("bidirectional"):
        return SignLSTM(config, num_classes)
    raise ValueError(f"Unknown KSL-HC architecture config: {config}")
