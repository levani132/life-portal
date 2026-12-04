package one.lifeportal.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.CountDownTimer
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileOutputStream
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * LP-179: the progress-photo camera, native (CameraX). A real photo instead of a frame from the
 * web's video stream; tap to focus, pinch to zoom, the volume keys (and a camera key) take the
 * shot. The web decides what shows: the angle's name and hint, the last photo as a guide or the
 * example outline, and the timer. The photo is written to the cache (an Intent cannot carry it)
 * and `LpCameraPlugin` hands it back as a data URL. Never mirrored; at most 2400 px on its long edge.
 */
class LpCameraActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_TITLE = "title"
        const val EXTRA_HINT = "hint"
        const val EXTRA_GUIDE = "guideUrl"
        const val EXTRA_OVERLAY = "overlay"
        const val EXTRA_FRONT = "front"
        const val EXTRA_TIMER = "timer"
        const val EXTRA_OPACITY = "guideOpacity"
        const val RESULT_PATH = "path"
        const val RESULT_KIND = "result"
        private const val MAX_EDGE = 2400
        private const val PERMISSION = 7
    }

    private lateinit var previewView: PreviewView
    private lateinit var guideView: ImageView
    private lateinit var outlineView: ImageView
    private lateinit var countLabel: TextView
    private lateinit var hintLabel: TextView
    private lateinit var shutter: View
    private lateinit var timerButton: Button
    private lateinit var slider: SeekBar
    private var imageCapture: ImageCapture? = null
    private var camera: Camera? = null
    private var front = true
    private var timer = 3
    private var countdown: CountDownTimer? = null
    private var busy = false
    private val worker = Executors.newSingleThreadExecutor()

    private val pickMedia = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        worker.execute {
            val bitmap = contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) } ?: return@execute
            deliver(bitmap)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        front = intent.getBooleanExtra(EXTRA_FRONT, true)
        timer = intent.getIntExtra(EXTRA_TIMER, 3)
        setContentView(layout())
        loadGuide()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) start()
        else ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.CAMERA), PERMISSION)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != PERMISSION) return
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) start()
        else finishWith("denied", null)
    }

    override fun onDestroy() {
        countdown?.cancel()
        worker.shutdown()
        super.onDestroy()
    }

    /** The volume keys and a camera key take the photo here, as in the phone's own camera. */
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || keyCode == KeyEvent.KEYCODE_CAMERA) {
            if (event?.repeatCount == 0) shoot()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    // ---- camera

    private fun start() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = future.get()
            val preview = Preview.Builder().build().also { it.setSurfaceProvider(previewView.surfaceProvider) }
            val capture = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).build()
            imageCapture = capture
            val selector = if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
            provider.unbindAll()
            camera = provider.bindToLifecycle(this, selector, preview, capture)
            // The last photo guides the way the preview shows: mirrored for the front camera.
            guideView.scaleX = if (front) -1f else 1f
        }, ContextCompat.getMainExecutor(this))
    }

    private fun shoot() {
        if (busy || countdown != null || imageCapture == null) return
        if (timer <= 0) return take()
        countLabel.visibility = View.VISIBLE
        countdown = object : CountDownTimer(timer * 1000L, 1000L) {
            override fun onTick(left: Long) {
                countLabel.text = ((left + 999) / 1000).toString()
            }
            override fun onFinish() {
                countdown = null
                countLabel.visibility = View.GONE
                take()
            }
        }.start()
    }

    private fun take() {
        val capture = imageCapture ?: return
        busy = true
        shutter.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY)
        capture.takePicture(worker, object : ImageCapture.OnImageCapturedCallback() {
            override fun onCaptureSuccess(image: ImageProxy) {
                val rotation = image.imageInfo.rotationDegrees
                val raw = image.toBitmap()
                image.close()
                val upright = if (rotation == 0) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postRotate(rotation.toFloat()) }, true)
                deliver(upright)
            }
            override fun onError(exception: ImageCaptureException) {
                busy = false
            }
        })
    }

    /** The photo, at most MAX_EDGE on its long side, written to the cache for the plugin to read. */
    private fun deliver(bitmap: Bitmap) {
        val scale = min(1f, MAX_EDGE.toFloat() / max(bitmap.width, bitmap.height))
        val sized = if (scale < 1f) Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).roundToInt(), (bitmap.height * scale).roundToInt(), true) else bitmap
        val file = File(cacheDir, "lp-camera-${System.currentTimeMillis()}.jpg")
        FileOutputStream(file).use { sized.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        runOnUiThread { finishWith("photo", file.absolutePath) }
    }

    private fun finishWith(kind: String, path: String?) {
        setResult(RESULT_OK, Intent().putExtra(RESULT_KIND, kind).apply { if (path != null) putExtra(RESULT_PATH, path) })
        finish()
    }

    // ---- guide

    private fun loadGuide() {
        intent.getStringExtra(EXTRA_OVERLAY)?.let { overlay ->
            try {
                val bytes = Base64.decode(overlay.substringAfter(","), Base64.DEFAULT)
                outlineView.setImageBitmap(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
            } catch (_: IllegalArgumentException) {
            }
        }
        val address = intent.getStringExtra(EXTRA_GUIDE)
        if (address == null || !address.startsWith("https://")) return
        worker.execute {
            val bitmap = try {
                URL(address).openStream().use { BitmapFactory.decodeStream(it) }
            } catch (_: Exception) {
                null
            } ?: return@execute
            runOnUiThread {
                guideView.setImageBitmap(bitmap)
                // The last photo is the guide; the example outline is only for a first photo.
                outlineView.visibility = View.GONE
                hintLabel.text = "Line yourself up with your last photo."
                slider.visibility = View.VISIBLE
            }
        }
    }

    // ---- layout

    private fun dp(value: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).roundToInt()

    private fun pill(text: String, description: String, onClick: () -> Unit) = Button(this).apply {
        this.text = text
        contentDescription = description
        setTextColor(Color.WHITE)
        isAllCaps = false
        textSize = 15f
        minWidth = dp(44)
        minimumWidth = dp(44)
        background = GradientDrawable().apply { cornerRadius = dp(22).toFloat(); setColor(Color.argb(46, 255, 255, 255)) }
        setOnClickListener { onClick() }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun layout(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
        }
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(28), dp(16), dp(8))
        }
        top.addView(pill("✕", "Close the camera") { finishWith("cancel", null) }, LinearLayout.LayoutParams(dp(44), dp(44)))
        top.addView(TextView(this).apply {
            text = intent.getStringExtra(EXTRA_TITLE) ?: ""
            setTextColor(Color.WHITE)
            textSize = 15f
            gravity = Gravity.CENTER
        }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        top.addView(pill("⟲", "Flip the camera") {
            front = !front
            start()
        }, LinearLayout.LayoutParams(dp(44), dp(44)))
        root.addView(top)

        val stage = FrameLayout(this)
        previewView = PreviewView(this).apply { scaleType = PreviewView.ScaleType.FILL_CENTER }
        stage.addView(previewView, FrameLayout.LayoutParams(-1, -1))
        guideView = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            alpha = intent.getFloatExtra(EXTRA_OPACITY, 0.35f)
        }
        stage.addView(guideView, FrameLayout.LayoutParams(-1, -1))
        outlineView = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            alpha = 0.85f
        }
        stage.addView(outlineView, FrameLayout.LayoutParams(-1, -1))
        hintLabel = TextView(this).apply {
            text = intent.getStringExtra(EXTRA_HINT) ?: ""
            setTextColor(Color.WHITE)
            textSize = 13f
            gravity = Gravity.CENTER
            setShadowLayer(6f, 0f, 0f, Color.BLACK)
        }
        stage.addView(hintLabel, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply { setMargins(dp(16), 0, dp(16), dp(12)) })
        countLabel = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 96f
            gravity = Gravity.CENTER
            visibility = View.GONE
        }
        stage.addView(countLabel, FrameLayout.LayoutParams(-1, -1))
        // Tap to focus there; pinch to zoom.
        val pinch = ScaleGestureDetector(this, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                val state = camera?.cameraInfo?.zoomState?.value ?: return false
                val next = (state.zoomRatio * detector.scaleFactor).coerceIn(state.minZoomRatio, min(state.maxZoomRatio, 5f))
                camera?.cameraControl?.setZoomRatio(next)
                return true
            }
        })
        stage.setOnTouchListener { _, event ->
            pinch.onTouchEvent(event)
            if (event.action == MotionEvent.ACTION_UP && !pinch.isInProgress) {
                val point = previewView.meteringPointFactory.createPoint(event.x, event.y)
                camera?.cameraControl?.startFocusAndMetering(FocusMeteringAction.Builder(point).build())
            }
            true
        }
        root.addView(stage, LinearLayout.LayoutParams(-1, 0, 1f))

        slider = SeekBar(this).apply {
            max = 70
            progress = (intent.getFloatExtra(EXTRA_OPACITY, 0.35f) * 100).roundToInt()
            visibility = View.GONE
            contentDescription = "How strongly the last photo shows"
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar?, value: Int, fromUser: Boolean) {
                    guideView.alpha = value / 100f
                }
                override fun onStartTrackingTouch(bar: SeekBar?) {}
                override fun onStopTrackingTouch(bar: SeekBar?) {}
            })
        }
        root.addView(slider, LinearLayout.LayoutParams(-1, -2).apply { setMargins(dp(24), dp(10), dp(24), 0) })

        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(24), dp(12), dp(24), dp(28))
        }
        bottom.addView(pill("▣", "Choose from your photos") {
            pickMedia.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        }, LinearLayout.LayoutParams(dp(44), dp(44)))
        bottom.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        shutter = View(this).apply {
            contentDescription = "Take the photo"
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.argb(77, 255, 255, 255))
                setStroke(dp(5), Color.WHITE)
            }
            setOnClickListener { shoot() }
        }
        bottom.addView(shutter, LinearLayout.LayoutParams(dp(68), dp(68)))
        bottom.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        timerButton = pill(timerText(), "Timer") {
            timer = if (timer == 0) 3 else if (timer == 3) 10 else 0
            timerButton.text = timerText()
        }
        bottom.addView(timerButton, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(44)))
        root.addView(bottom)
        return root
    }

    private fun timerText() = if (timer == 0) "⏱ Off" else "⏱ ${timer}s"
}
