"""Global settings menu navigation for host tests, with real PARA gestures
(turn/press) through the 32k menu tree: GLOBAL SETTINGS -> AUDIO (INPUT GAIN,
OUTPUT LEVEL, OUTPUT MODE, CAB OVERRIDE, GLOBAL EQ -> BASS/MIDDLE/TREBLE, INSTRUMENT),
DISPLAY (HOME SCREEN, SIGNAL CHAIN (hidden while HOME is STOMP), LIST, SETLIST LOOP, BRIGHTNESS), FOOTSWITCH (FOOTSWITCH (hidden
while HOME is STOMP), FOOTSWITCH HOLD, LED ON, LED OFF), TAP TEMPO (TAP TEMPO, TAP
NOTE, TAP TARGET, TEMPO LIGHT), SYSTEM (FIRMWARE, VERSION, RESET SETTINGS, FACTORY
RESET). Row numbers are the firmware's SET_* rows."""
IN_GAIN,OUT_LEVEL,OUT_MODE,CAB,BRIGHT,HOME,HOLD,VERSION,RESET,FACTORY,EQ_BASS,EQ_MIDDLE,EQ_TREBLE,TAP_NOTE,TEMPO_LIGHT,TAP_TEMPO,TAP_TARGET,BACK=range(18)
FOOTSWITCH=18
FIRMWARE=19
DIRECT_MONITOR=20
BLUETOOTH=21
LED_ON=22
LED_OFF=23
CHAIN=24
LIST=25
USB_REC=26
INSTRUMENT=27
LOOP=28
EQ_F1,EQ_F2,EQ_F3,EQ_Q1,EQ_Q2,EQ_Q3,EQ_POWER,EQ_SHELVES=range(29,37)
WALLPAPER,WP_BRIGHT,LED_PRESET,LED_ON_R,LED_ON_G,LED_ON_B,LED_OFF_R,LED_OFF_G,LED_OFF_B=range(37,46)
LED_FX,LED_FX_SPEED,TUNER_LED,WP_TINT,AUTO_DIM,SCREENSAVER,STEALTH,DAILY_MOOD,STAGE_LOCK,TIMER,GAME_FLAPPY,GAME_PITCH,SECRET=range(46,59)
TOP_AUDIO,TOP_DISPLAY,TOP_FOOT,TOP_TAP,TOP_SYSTEM,TOP_EXTRAS,TOP_BACK=range(7)
AUDIO_EQ=4
PATH={INSTRUMENT:(TOP_AUDIO,None,6),BLUETOOTH:(TOP_SYSTEM,None,2),DIRECT_MONITOR:(TOP_AUDIO,None,5),IN_GAIN:(TOP_AUDIO,None,0),OUT_LEVEL:(TOP_AUDIO,None,1),OUT_MODE:(TOP_AUDIO,None,2),CAB:(TOP_AUDIO,None,3),
      EQ_POWER:(TOP_AUDIO,AUDIO_EQ,0),EQ_SHELVES:(TOP_AUDIO,AUDIO_EQ,1),
      EQ_BASS:(TOP_AUDIO,AUDIO_EQ,4),EQ_MIDDLE:(TOP_AUDIO,AUDIO_EQ,7),EQ_TREBLE:(TOP_AUDIO,AUDIO_EQ,10),
      HOME:(TOP_DISPLAY,None,0),CHAIN:(TOP_DISPLAY,None,1),LIST:(TOP_DISPLAY,None,2),LOOP:(TOP_DISPLAY,None,3),BRIGHT:(TOP_DISPLAY,None,4),WALLPAPER:(TOP_DISPLAY,None,5),WP_BRIGHT:(TOP_DISPLAY,None,6),
      FOOTSWITCH:(TOP_FOOT,None,0),HOLD:(TOP_FOOT,None,1),LED_ON:(TOP_FOOT,None,2),LED_ON_R:(TOP_FOOT,None,3),LED_ON_G:(TOP_FOOT,None,4),LED_ON_B:(TOP_FOOT,None,5),LED_OFF:(TOP_FOOT,None,6),LED_OFF_R:(TOP_FOOT,None,7),LED_OFF_G:(TOP_FOOT,None,8),LED_OFF_B:(TOP_FOOT,None,9),LED_PRESET:(TOP_FOOT,None,10),
      TAP_TEMPO:(TOP_TAP,None,0),TAP_NOTE:(TOP_TAP,None,1),TAP_TARGET:(TOP_TAP,None,2),TEMPO_LIGHT:(TOP_TAP,None,3),
      FIRMWARE:(TOP_SYSTEM,None,0),VERSION:(TOP_SYSTEM,None,1),RESET:(TOP_SYSTEM,None,2),FACTORY:(TOP_SYSTEM,None,3),
      LED_FX:(TOP_EXTRAS,None,0),LED_FX_SPEED:(TOP_EXTRAS,None,1),TUNER_LED:(TOP_EXTRAS,None,2),WP_TINT:(TOP_EXTRAS,None,3),AUTO_DIM:(TOP_EXTRAS,None,4),SCREENSAVER:(TOP_EXTRAS,None,5),STEALTH:(TOP_EXTRAS,None,6),DAILY_MOOD:(TOP_EXTRAS,None,7),STAGE_LOCK:(TOP_EXTRAS,None,8),TIMER:(TOP_EXTRAS,None,9),GAME_FLAPPY:(TOP_EXTRAS,None,10),GAME_PITCH:(TOP_EXTRAS,None,11),SECRET:(TOP_EXTRAS,None,12)}
def turn_to(c,pos):c.ge_turn(pos-c.ge_settings_pos())
def top(c):
    """Back up to the GLOBAL SETTINGS list through each submenu's BACK row."""
    while c.ge_settings_menu():turn_to(c,c.ge_settings_count()-1);c.ge_press()
def go_row(c,row):
    top(c)
    if row==BACK:turn_to(c,TOP_BACK);return
    first,sub,pos=PATH[row];turn_to(c,first);c.ge_press()
    if sub is not None:turn_to(c,sub);c.ge_press()
    if row in (RESET,FACTORY) and hasattr(c,"ge_bluetooth_now"):pos+=1   # BLUETOOTH comes before both reset options
    if row==INSTRUMENT and not hasattr(c,"ge_monitor_now"):pos-=1   # no DIRECT MONITORING without USB audio
    turn_to(c,pos)
    if c.ge_settings_row()!=row and row not in (CHAIN,FOOTSWITCH):turn_to(c,pos-1)   # DISPLAY without SIGNAL CHAIN, FOOTSWITCH without FOOTSW (HOME = STOMP)
    assert c.ge_settings_row()==row,(row,c.ge_settings_row())
def leave(c):
    """Save and leave from anywhere in the settings list."""
    go_row(c,BACK);c.ge_press()
def set_value(c,row,turns):
    go_row(c,row);c.ge_press();c.ge_turn(turns);c.ge_press()

def open_on_first_row(c):
    """2026-12-05: a press on the chain opens the block menu on the effect (its name, two thirds of the screen). The
    older tests count turns from the first control, so for them a press that opens the menu of a full block also turns
    once onto that control (an empty block's menu stays on the effect, as it always did)."""
    if getattr(c,'_first_row',False):return
    press,turn=c.ge_press,c.ge_turn
    def wrapped():
        before=c.ge_view();press()
        if before in (0,13) and c.ge_view()==1 and c.ge_type(c.ge_selected())!=255:turn(1)
    c.ge_press=wrapped;c._first_row=True;c._raw_press=press
