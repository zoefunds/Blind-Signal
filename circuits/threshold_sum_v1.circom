pragma circom 2.2.3;
include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/bitify.circom";

// Domain constants are versioned protocol constants, not secrets.
template ThresholdSumV1() {
    signal input values[16];
    signal input salt;
    signal input root;
    signal input scope_tag;
    signal input snapshot_version;
    signal input template_id;
    signal input threshold;
    signal input job_context;
    signal output answer;
    signal output job_tag;

    component valueBits[16];
    component versionBits = Num2Bits(64);
    versionBits.in <== snapshot_version;
    (template_id - 1) * (template_id - 2) === 0;
    component saltZero = IsZero();
    saltZero.in <== salt;
    saltZero.out === 0;
    component thresholdBits = Num2Bits(36);
    thresholdBits.in <== threshold;
    component thresholdZero = IsZero();
    thresholdZero.in <== threshold;
    thresholdZero.out === 0;

    component initial = Poseidon(5);
    initial.inputs[0] <== 1; // SNAPSHOT_V1
    initial.inputs[1] <== scope_tag;
    initial.inputs[2] <== template_id;
    initial.inputs[3] <== snapshot_version;
    initial.inputs[4] <== salt;
    component rows[16];
    var total = 0;
    for (var i = 0; i < 16; i++) {
        valueBits[i] = Num2Bits(32);
        valueBits[i].in <== values[i];
        total += values[i];
        rows[i] = Poseidon(4);
        rows[i].inputs[0] <== 2; // ROW_V1
        if (i == 0) { rows[i].inputs[1] <== initial.out; }
        else { rows[i].inputs[1] <== rows[i-1].out; }
        rows[i].inputs[2] <== i;
        rows[i].inputs[3] <== values[i];
    }
    root === rows[15].out;
    component totalBits = Num2Bits(36);
    totalBits.in <== total;
    component lt = LessThan(36);
    lt.in[0] <== total;
    lt.in[1] <== threshold;
    answer <== 1 - lt.out;
    answer * (answer - 1) === 0;
    component tag = Poseidon(5);
    tag.inputs[0] <== 3; // JOB_V1
    tag.inputs[1] <== job_context;
    tag.inputs[2] <== root;
    tag.inputs[3] <== threshold;
    tag.inputs[4] <== answer;
    job_tag <== tag.out;
}

component main {public [root, scope_tag, snapshot_version, template_id, threshold, job_context]} = ThresholdSumV1();
