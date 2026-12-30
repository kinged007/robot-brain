import AudioToolbox
import AVFoundation
import ExpoModulesCore

public class RecordingFeedbackModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RecordingFeedback")

    // iOS mutes haptics and system sounds while the microphone records unless this is set.
    AsyncFunction("allow") {
      try AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
    }

    // A system sound, because the recording session category gives audio players no output.
    Function("chime") {
      AudioServicesPlaySystemSound(1113)
    }
  }
}
