#!/bin/zsh
# Builds demo/aerly-demo.mp4 from frames/*.jpg + narration (macOS `say`) using ffmpeg.
set -e
cd "$(dirname "$0")"
VOICE="${VOICE:-Samantha}"; RATE="${RATE:-165}"
mkdir -p build
typeset -a T
T[1]="Meet Aerly, an assistant that helps families and communities breathe smarter through severe winter smog. Right now in Delhi, the air quality index is two fifty seven. Very unhealthy."
T[2]="Live data becomes a twenty four hour forecast. The outlined bars mark the cleanest two hours, two to four P M. That is your window to air out the home, run errands, and let the kids play."
T[3]="Tell Aerly who is at home, how you commute, and how you heat and cook. The whole plan reshapes itself around your family."
T[4]="You get a low emission routine for morning, midday, evening and night, with what to do, and how much exposure each block removes."
T[5]="Indoor air hacks are ranked for your home. From sealing leaks to a sixty dollar do it yourself filter box, each shows its effort, cost and impact."
T[6]="Sustainable swaps cut smog and carbon together. Take the metro, ditch wood and coal heating, and cook on induction."
T[7]="Now, the direct impact. With no changes, this household breathes in about one sixty three micrograms per cubic metre a day. Roughly seven cigarettes worth of particles."
T[8]="Flip on every protection and watch the shield clear. Exposure falls to thirty nine, seventy six percent lower, and the commute swap saves about one hundred eighty kilograms of carbon a year. These are estimates, not medical advice."
T[9]="Step into the new three D Home Air Lab. This cutaway of your home shows smog streaming in through the window, and rising from the stove and the fire. With no protection, outdoor smog of two seventeen puts the living room at two twelve, and the bedroom at one eighty seven."
T[10]="Now seal the windows, add a bedroom filter, cook cleaner, and stop burning indoors. The living room falls to one eleven, and the bedroom drops to just forty eight. A seventy four percent cut, right where you sleep."
T[11]="And ask the assistant anything, by typing or by voice. It answers using your live air data. Aerly. Breathe easier."
rm -f build/list.txt
for i in 1 2 3 4 5 6 7 8 9 10 11; do
  if [ -x voice/venv/bin/python ] && [ -f voice/models/en_US-lessac-medium.onnx ] && [ -z "$USE_SAY" ]; then
    echo "${T[$i]}" | voice/venv/bin/python -m piper -m voice/models/en_US-lessac-medium.onnx --length-scale 1.08 --sentence-silence 0.35 -f build/a$i.aiff.wav 2>/dev/null
    mv build/a$i.aiff.wav build/a$i.aiff
  else
    say -v "$VOICE" -r "$RATE" -o build/a$i.aiff "${T[$i]}"
  fi
  D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 build/a$i.aiff)
  LEN=$(python3 -c "print(round($D+0.9,2))"); N=$(python3 -c "print(int(($D+0.9)*25))")
  ffmpeg -y -loglevel error -i frames/$i.jpg \
    -vf "scale=3024:-2,zoompan=z='1+0.00035*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${N}:s=1920x1006:fps=25,pad=1920:1080:0:37:0x080b11,format=yuv420p" \
    -t $LEN -c:v libx264 -preset medium -crf 18 build/v$i.mp4
  ffmpeg -y -loglevel error -i build/a$i.aiff -af "apad=pad_dur=0.9" -t $LEN -ar 44100 -ac 2 build/a$i.wav
  ffmpeg -y -loglevel error -i build/v$i.mp4 -i build/a$i.wav -c:v copy -c:a aac -b:a 160k -shortest build/s$i.mp4
  echo "file 's$i.mp4'" >> build/list.txt
done
ffmpeg -y -loglevel error -f concat -safe 0 -i build/list.txt -c copy aerly-demo.mp4
ffprobe -v error -show_entries format=duration,size -of default=nw=1 aerly-demo.mp4
