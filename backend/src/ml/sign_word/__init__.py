"""Production runtime for the KSL-HC per-sign word models, NumPy only.

* ``education``  -- Deep-LSTM, 63 words (``lstm_deep.pth``)
* ``healthcare`` -- LSTM, 50 words (``best_model.pth``)

Checkpoints are converted once with ``scripts/export_sign_word_model.py``
(needs torch); production loads the resulting .npz with NumPy alone, so the
image needs neither torch nor any new dependency.
"""

from .network import SignWordNetwork
from .predictor import SignRejected, SignWordPrediction, SignWordPredictor

__all__ = ["SignRejected", "SignWordNetwork", "SignWordPrediction", "SignWordPredictor"]
