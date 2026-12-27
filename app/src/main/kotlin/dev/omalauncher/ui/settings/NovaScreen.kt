package dev.omalauncher.ui.settings

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import dev.omalauncher.R
import dev.omalauncher.nova.NovaLink
import dev.omalauncher.nova.NovaMessage
import dev.omalauncher.nova.NovaProblem
import dev.omalauncher.theme.LauncherStyle
import dev.omalauncher.theme.Palette
import dev.omalauncher.ui.BracketAction
import dev.omalauncher.ui.CodeBlock
import dev.omalauncher.ui.Mono
import dev.omalauncher.ui.OverlayPanel
import dev.omalauncher.ui.ReadingWidth
import dev.omalauncher.ui.TextSize
import dev.omalauncher.ui.card
import kotlinx.coroutines.delay

private const val TOKEN_COMMAND = "cat ~/nova/etc/panel.token"
private const val REFRESH_MS = 5_000L

@Composable
fun NovaScreen(
    nova: NovaLink,
    onDismiss: () -> Unit,
) {
    var linking by rememberSaveable { mutableStateOf(!nova.linked) }
    LaunchedEffect(nova.port, nova.token) {
        while (true) {
            nova.refresh()
            delay(REFRESH_MS)
        }
    }
    OverlayPanel(stringResource(R.string.nova_title), onDismiss, contentWidth = ReadingWidth) {
        StatusRow(nova, linking) { linking = !linking }
        if (linking) LinkCard(nova) { linking = false }
        Messages(nova)
        AskField(nova)
    }
}

@Composable
private fun StatusRow(
    nova: NovaLink,
    linking: Boolean,
    onLink: () -> Unit,
) {
    val status = nova.status
    val text =
        when {
            !nova.linked -> stringResource(R.string.nova_not_linked)
            nova.problem != null -> problemText(nova.problem!!)
            status == null -> stringResource(R.string.settings_checking)
            !status.running -> stringResource(R.string.nova_asleep)
            else -> stringResource(R.string.nova_online, status.up, status.total, status.model.orEmpty())
        }
    val color = if (nova.problem != null) Palette.red else if (status?.running == true) Palette.accent else Palette.muted
    Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        BasicText(text, Modifier.weight(1f), style = Mono.copy(color = color, fontSize = TextSize.Small))
        if (status != null) {
            BracketAction(stringResource(if (status.running) R.string.nova_stop else R.string.nova_start), Palette.muted) { nova.power(!status.running) }
        }
        BracketAction(stringResource(R.string.nova_link), if (linking) Palette.accent else Palette.muted, onClick = onLink)
    }
}

@Composable
private fun LinkCard(
    nova: NovaLink,
    onSaved: () -> Unit,
) {
    var port by remember { mutableStateOf(nova.port.toString()) }
    var token by remember { mutableStateOf(nova.token) }
    val number = port.toIntOrNull()?.takeIf { it in 1..65535 }
    val ready = number != null && token.any { it in '!'..'~' }

    fun save() {
        if (!ready) return
        nova.link(number, token.filter { it in '!'..'~' })
        onSaved()
    }

    Column(Modifier.padding(bottom = 8.dp).card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BasicText(stringResource(R.string.nova_link_about), style = Mono.copy(color = Palette.muted, fontSize = TextSize.Small))
        CodeBlock(TOKEN_COMMAND)
        Field(token, R.string.nova_token, { token = it }, KeyboardType.Password, ImeAction.Next, hidden = true)
        Field(port, R.string.nova_port, { port = it.filter(Char::isDigit).take(5) }, KeyboardType.Number, ImeAction.Done, onDone = ::save)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            BracketAction(stringResource(R.string.nova_save), if (ready) Palette.accent else Palette.muted, onClick = ::save)
        }
    }
}

@Composable
private fun ColumnScope.Messages(nova: NovaLink) {
    val list = rememberLazyListState()
    val last = nova.messages.lastOrNull()
    LaunchedEffect(nova.messages.size, last?.text?.length, last?.problem) {
        if (nova.messages.isNotEmpty()) list.scrollToItem(nova.messages.lastIndex, Int.MAX_VALUE / 2)
    }
    LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (nova.messages.isEmpty()) {
            item { BasicText(stringResource(R.string.nova_empty), Modifier.padding(vertical = 16.dp), style = Mono.copy(color = Palette.muted)) }
        }
        items(nova.messages) { Message(it, waiting = nova.busy && it === last) }
    }
}

@Composable
private fun Message(
    message: NovaMessage,
    waiting: Boolean,
) {
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        BasicText(
            if (message.fromUser) stringResource(R.string.nova_you) else NovaLink.BIN,
            style = Mono.copy(color = if (message.fromUser) Palette.muted else Palette.accent, fontSize = TextSize.Small),
        )
        if (message.text.isNotEmpty()) SelectionContainer { BasicText(message.text, style = Mono) }
        if (waiting && message.text.isEmpty()) BasicText(stringResource(R.string.nova_thinking), style = Mono.copy(color = Palette.muted))
        message.problem?.let { BasicText(problemText(it), style = Mono.copy(color = Palette.red, fontSize = TextSize.Small)) }
    }
}

@Composable
private fun AskField(nova: NovaLink) {
    var text by rememberSaveable { mutableStateOf("") }
    val ready = nova.linked && !nova.busy && text.isNotBlank()

    fun send() {
        if (!ready) return
        nova.ask(text)
        text = ""
    }

    Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) { Field(text, R.string.nova_hint, { text = it }, KeyboardType.Text, ImeAction.Send, lines = 5, onDone = ::send) }
        BracketAction(stringResource(R.string.nova_send), if (ready) Palette.accent else Palette.muted, onClick = ::send)
    }
}

@Composable
private fun Field(
    text: String,
    @StringRes hint: Int,
    onChange: (String) -> Unit,
    keyboard: KeyboardType,
    action: ImeAction,
    hidden: Boolean = false,
    lines: Int = 1,
    onDone: () -> Unit = {},
) {
    BasicTextField(
        value = text,
        onValueChange = onChange,
        singleLine = lines == 1,
        maxLines = lines,
        textStyle = Mono.copy(fontSize = TextSize.Item),
        cursorBrush = SolidColor(Palette.accent),
        visualTransformation = if (hidden) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard, imeAction = action),
        keyboardActions = KeyboardActions(onDone = { onDone() }, onSend = { onDone() }),
        modifier =
            Modifier
                .fillMaxWidth()
                .clip(LauncherStyle.shape(12.dp))
                .background(Palette.background)
                .padding(horizontal = 14.dp, vertical = 12.dp),
        decorationBox = { field ->
            Box {
                if (text.isEmpty()) BasicText(stringResource(hint), style = Mono.copy(color = Palette.muted, fontSize = TextSize.Item))
                field()
            }
        },
    )
}

@Composable
private fun problemText(problem: NovaProblem) =
    when (problem.kind) {
        NovaProblem.Kind.Unreachable -> stringResource(R.string.nova_unreachable)
        NovaProblem.Kind.WrongToken -> stringResource(R.string.nova_wrong_token)
        NovaProblem.Kind.Interrupted -> stringResource(R.string.nova_interrupted)
        NovaProblem.Kind.Refused -> stringResource(R.string.nova_refused, problem.detail)
    }
